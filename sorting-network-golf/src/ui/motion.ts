// AC-18 and AC-19: how the board's trace moves.
//
// The timings are a pure plan; `animateBoard` applies it to the elements the
// board drew, through the Web Animations API (no style attribute, no class).
// Nothing else waits for it: the count, the status and the live region are
// written before it starts.

/** "Replay" goes at 250 ms per comparator... */
export const REPLAY_STEP = 250;
/** ...or faster, so that the whole trace takes at most 3 s. */
export const REPLAY_MAX = 3000;
/** After an add, the outputs and their circles show within 0.5 s of the press. */
export const ADD_MAX = 500;

export interface Timing {
  readonly delay: number;
  readonly duration: number;
}

export interface MotionPlan {
  /** The segment of the trace between column c and c + 1 (column 0 is the input), or null: drawn at once. */
  segment(c: number): Timing | null;
  /** Comparator j's own step: its swap mark, or its numbers on a sorted hole; null: drawn at once. */
  step(j: number): Timing | null;
  /** The new comparator itself (after an add), or null. */
  comparator(j: number): Timing | null;
  /** The output digits, their circles and "unsorted". */
  readonly outputs: Timing;
  /** When the last movement ends. */
  readonly end: number;
}

/** The time per column for Replay of a network of length comparators. */
export function replayStep(length: number): number {
  // length + 1 segments, then the outputs, which take at most one step.
  return Math.min(REPLAY_STEP, Math.floor(REPLAY_MAX / (length + 2)));
}

/** "Replay", and the real numbers of a sorted hole: the whole trace, column by column. */
export function replayPlan(length: number): MotionPlan {
  const step = replayStep(length);
  const outputs = { delay: (length + 1) * step, duration: Math.min(150, step) };
  return {
    segment: (c) => ({ delay: c * step, duration: step }),
    step: (j) => ({ delay: (j + 1) * step, duration: Math.min(120, step) }),
    comparator: () => null,
    outputs,
    end: outputs.delay + outputs.duration,
  };
}

/** An add to a hole that still does not sort: only the new comparator's step and the outputs move. */
export function addPlan(length: number): MotionPlan {
  const last = length - 1;
  const outputs = { delay: 330, duration: 120 };
  return {
    segment: (c) => (c === length ? { delay: 80, duration: 250 } : null),
    step: (j) => (j === last ? { delay: 0, duration: 120 } : null),
    comparator: (j) => (j === last ? { delay: 0, duration: 120 } : null),
    outputs,
    end: outputs.delay + outputs.duration,
  };
}

const DRAW: Keyframe[] = [
  { strokeDasharray: '1', strokeDashoffset: 1, strokeLinecap: 'butt' },
  { strokeDasharray: '1', strokeDashoffset: 0, strokeLinecap: 'butt' },
];
// The fade-in is the only place the board uses opacity below 1 (AC-35).
const FADE: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

function run(el: Element, frames: Keyframe[], t: Timing | null): void {
  if (!t || typeof (el as HTMLElement).animate !== 'function') return;
  (el as HTMLElement).animate(frames, { delay: t.delay, duration: t.duration, easing: 'linear', fill: 'backwards' });
}

/**
 * Moves what the board drew (src/ui/board.ts marks it with data-col,
 * data-step, data-index and data-out) as the plan says.
 */
export function animateBoard(svg: SVGSVGElement, plan: MotionPlan): void {
  for (const el of svg.querySelectorAll('[data-col]')) run(el, DRAW, plan.segment(Number(el.getAttribute('data-col'))));
  for (const el of svg.querySelectorAll('[data-step]')) run(el, FADE, plan.step(Number(el.getAttribute('data-step'))));
  for (const el of svg.querySelectorAll('.comparator[data-index]')) run(el, FADE, plan.comparator(Number(el.getAttribute('data-index'))));
  for (const el of svg.querySelectorAll('[data-out]')) run(el, FADE, plan.outputs);
}
