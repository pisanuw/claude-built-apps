/**
 * The build order (SPEC section 4, "Build order"; AC-38, AC-39).
 *
 * The grounded bricks come first, by layer, in steps of at most `stepSize`
 * bricks, each step one layer's bricks by y, then x. Then the hung bricks, in
 * the order of a breadth-first search from the grounded set over the
 * connections (each hung brick's parent is the brick it was reached from),
 * in steps of their own: a new step starts when the layer changes in that
 * order or after `stepSize` bricks, so every step holds one layer's bricks.
 * A model with a floating brick has no steps. The same bricks give the same
 * steps on every run. Integers only.
 */
import { LIMITS, type Limits } from './limits';
import { partsList, type PartRow } from './parts';
import { classify } from './stability';
import { sortBricks, type Brick } from './tiling';

export interface Step {
  /** The layer every brick of the step is in, 0-based. */
  readonly layer: number;
  /** True for a step of hung bricks ("Hanging bricks"). */
  readonly hanging: boolean;
  /** Its bricks, in placement order. */
  readonly bricks: readonly Brick[];
}

export type StepsResult =
  | {
      readonly ok: true;
      readonly steps: readonly Step[];
      /** Each hung brick's parent: the brick the search reached it from. */
      readonly parentOf: ReadonlyMap<Brick, Brick>;
    }
  | { readonly ok: false; readonly error: 'floating'; readonly floating: readonly Brick[] };

export function buildSteps(bricks: readonly Brick[], limits: Pick<Limits, 'stepSize' | 'weakMinArea'> = LIMITS): StepsResult {
  const sorted = sortBricks(bricks);
  const { status, edges } = classify(sorted, limits);
  const floating = sorted.filter((_, i) => status[i] === 'floating');
  if (floating.length > 0) return { ok: false, error: 'floating', floating };

  const steps: Step[] = [];
  const size = Math.max(1, limits.stepSize);
  // The grounded bricks, already by layer, then y, then x.
  const grounded: number[] = [];
  sorted.forEach((_, i) => {
    if (status[i] === 'grounded') grounded.push(i);
  });
  const chunk = (order: readonly number[], hanging: boolean): void => {
    let cur: Brick[] = [];
    let layer = -1;
    for (const i of order) {
      const b = sorted[i];
      if (cur.length > 0 && (b.z !== layer || cur.length >= size)) {
        steps.push({ layer, hanging, bricks: cur });
        cur = [];
      }
      layer = b.z;
      cur.push(b);
    }
    if (cur.length > 0) steps.push({ layer, hanging, bricks: cur });
  };
  chunk(grounded, false);

  // The breadth-first search from the grounded set. The edges are by upper brick, then lower;
  // each brick's neighbours are listed in the canonical order of the bricks.
  const n = sorted.length;
  const neighbours: number[][] = Array.from({ length: n }, () => []);
  for (const e of edges) {
    neighbours[e.lower].push(e.upper);
    neighbours[e.upper].push(e.lower);
  }
  for (const list of neighbours) list.sort((a, b) => a - b);
  const seen = new Uint8Array(n);
  const queue: number[] = [...grounded];
  for (const i of grounded) seen[i] = 1;
  const parentOf = new Map<Brick, Brick>();
  const hung: number[] = [];
  for (let head = 0; head < queue.length; head += 1) {
    const i = queue[head];
    for (const j of neighbours[i]) {
      if (seen[j]) continue;
      seen[j] = 1;
      parentOf.set(sorted[j], sorted[i]);
      hung.push(j);
      queue.push(j);
    }
  }
  chunk(hung, true);
  return { ok: true, steps, parentOf };
}

/** "Layer 5" (counted from 1 for people) or "Hanging bricks" (AC-39). */
export function stepTitle(step: Step): string {
  return step.hanging ? 'Hanging bricks' : `Layer ${step.layer + 1}`;
}

/** A step's parts, in the order of the parts list (AC-9). */
export function stepParts(step: Step): PartRow[] {
  return partsList(step.bricks);
}

/** "2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red": the parts of a step, colours in lower case. */
export function partsPhrase(rows: readonly PartRow[]): string {
  return rows.map((r) => `${r.count} x ${r.description} ${r.colour.toLowerCase()}`).join(', ');
}

/** "Add: 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red" (AC-39). */
export function stepAddText(step: Step): string {
  return `Add: ${partsPhrase(stepParts(step))}`;
}

/** "Step 14 of 52: Layer 5. Add 2 x Brick 2 x 4 red, 1 x Brick 1 x 2 red." (AC-40's live region; steps counted from 1). */
export function stepSentence(steps: readonly Step[], index: number): string {
  const step = steps[index];
  return `Step ${index + 1} of ${steps.length}: ${stepTitle(step)}. Add ${partsPhrase(stepParts(step))}.`;
}
