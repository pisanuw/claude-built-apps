/** The layout port against draw.py (test/fixtures/draw.json, made by scripts/make-fixtures.py). */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apply, START, type Diagram } from '../src/engine/engine';
import { layout, minCostFlow } from '../src/draw/layout';
import { readJson, type DrawFixture } from './helpers';

const fixture = readJson<DrawFixture & { draw_sha256: string; made: string }>('test/fixtures/draw.json');

describe('layout() is draw.py layout()', () => {
  it('names the copy of draw.py it was made from', () => {
    expect(fixture.made).toMatch(/2a6b9a4/);
    const sha = createHash('sha256').update(fs.readFileSync('scripts/reference/draw.py')).digest('hex');
    expect(fixture.draw_sha256).toBe(sha);
  });

  it.each(fixture.drawings.map((f) => [f.name, f] as const))('%s: the same points, chains and rectangles', (_name, f) => {
    const d: Diagram = { theta: f.theta, outer: f.outer };
    const got = layout(d);
    expect(got.points).toEqual(f.points);
    expect(Object.fromEntries([...got.chains].map(([k, v]) => [String(k), v]))).toEqual(f.chains);
    expect(Object.fromEntries([...got.rects].map(([k, v]) => [String(k), v]))).toEqual(f.rects);
  });

  it('the spiral of the fixture is the 24-move replay of AC-7', () => {
    let d = START;
    for (const t of fixture.spiral.split('-')) {
      const r = apply(d, t);
      if (!r.ok) throw r.error;
      d = r.diagram;
    }
    const spiral = fixture.drawings.find((x) => x.name === 'spiral');
    expect(d.theta).toEqual(spiral?.theta);
  });

  it('minCostFlow meets the supplies at the least cost on a small case', () => {
    // two nodes and one arc each way: one unit from 0 to 1
    expect(minCostFlow(2, [[0, 1], [1, 0]], [1, -1])).toEqual([1, 0]);
    // three in a row: two units from 0 reach 2 through 1
    expect(minCostFlow(3, [[0, 1], [1, 2], [2, 1], [1, 0]], [2, 0, -2])).toEqual([2, 2, 0, 0]);
    expect(minCostFlow(1, [], [0])).toEqual([]);
  });
});
