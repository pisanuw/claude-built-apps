/**
 * The search's code as the measure runs it on the page's thread (AC-51,
 * D-61): Chromium's CPU throttling reaches a page's main thread but not its
 * Web Workers, so the throttled measure runs the worker's own step loop
 * (src/worker/runner.ts makes 1,000 moves a step) here. Bundled by
 * e2e/measure.spec.ts only; the app does not ship it.
 */
import { Search, type Effort } from '../src/core/improve';
import { parseLayerText } from '../src/core/layer-text';
import { tileGreedy } from '../src/core/tiling';

export function timeSearch(text: string, effort: Effort): { bricks: number; moves: number; ms: number } {
  const r = parseLayerText(text);
  if (!r.ok) throw new Error(r.error.message);
  const bricks = tileGreedy(r.model);
  const t0 = performance.now();
  const s = new Search(r.model, bricks, 1, effort);
  while (!s.finished()) s.step(1000);
  s.result();
  return { bricks: bricks.length, moves: s.total, ms: performance.now() - t0 };
}
