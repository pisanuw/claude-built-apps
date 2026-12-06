/** AC-23: the maps are mirror-symmetric for the two players, have 4 to 12 ore nodes and a path from base to base. */
import { describe, expect, it } from 'vitest';
import { getMap, MAP_FILES, MAP_IDS, parseMap, type GameMap, type Point } from '../src/core/maps/index.ts';

function bfs(m: GameMap, from: Point): Int32Array {
  const dist = new Int32Array(m.width * m.height).fill(-1);
  const blocked = (x: number, y: number) => m.walls[y * m.width + x] === 1 || m.nodes.some((n) => n.x === x && n.y === y);
  const q: Point[] = [from];
  dist[from.y * m.width + from.x] = 0;
  while (q.length) {
    const p = q.shift()!;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x < 0 || y < 0 || x >= m.width || y >= m.height || blocked(x, y) || dist[y * m.width + x] >= 0) continue;
      dist[y * m.width + x] = dist[p.y * m.width + p.x] + 1;
      q.push({ x, y });
    }
  }
  return dist;
}

describe('AC-23: Open field and Corridor, and AC-84: Ore rush', () => {
  it('has the two maps of milestone 1 and Ore rush (milestone 4, with the hub), with the sizes of SPEC section 4', () => {
    expect(MAP_IDS).toEqual(['open-field', 'corridor', 'ore-rush']);
    expect([getMap('ore-rush').width, getMap('ore-rush').height]).toEqual([32, 32]);
    expect(getMap('ore-rush').name).toBe('Ore rush');
    expect([getMap('open-field').width, getMap('open-field').height]).toEqual([32, 32]);
    expect([getMap('corridor').width, getMap('corridor').height]).toEqual([40, 24]);
  });

  for (const id of ['open-field', 'corridor', 'ore-rush']) {
    describe(id, () => {
      const m = getMap(id);
      const rot = (p: Point) => ({ x: m.width - 1 - p.x, y: m.height - 1 - p.y });
      it('is the same turned 180 degrees: walls, nodes, and base B where base A turns to', () => {
        for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
          const r = rot({ x, y });
          expect(m.walls[y * m.width + x], `${x},${y}`).toBe(m.walls[r.y * m.width + r.x]);
        }
        const key = (p: Point) => `${p.x},${p.y}`;
        expect(new Set(m.nodes.map((n) => key(rot(n))))).toEqual(new Set(m.nodes.map(key)));
        expect(rot(m.bases[0])).toEqual(m.bases[1]);
      });
      it('has between 4 and 12 resource nodes', () => {
        expect(m.nodes.length).toBeGreaterThanOrEqual(4);
        expect(m.nodes.length).toBeLessThanOrEqual(12);
      });
      it('gives both bases the same distance to the nearest ore, and a path from each base to the other', () => {
        const near = (base: Point) => {
          const d = bfs(m, base);
          return Math.min(...m.nodes.map((n) => Math.min(...[[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => d[(n.y + dy) * m.width + n.x + dx] ?? -1).filter((v) => v >= 0))));
        };
        expect(near(m.bases[0])).toBe(near(m.bases[1]));
        expect(Number.isFinite(near(m.bases[0]))).toBe(true);
        const d = bfs(m, m.bases[0]);
        const b = m.bases[1];
        const around = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => d[(b.y + dy) * m.width + b.x + dx]).filter((v) => v > 0);
        expect(around.length).toBeGreaterThan(0);
      });
    });
  }

  it('refuses a malformed map file', () => {
    const good = MAP_FILES[0];
    expect(() => parseMap({ ...good, rows: good.rows.slice(1) })).toThrow(/rows do not match/);
    expect(() => parseMap({ ...good, rows: good.rows.map((r) => r.replace('A', '.')) })).toThrow(/needs bases/);
    expect(() => parseMap({ ...good, rows: good.rows.map((r, i) => (i === 0 ? `x${r.slice(1)}` : r)) })).toThrow(/unknown cell/);
    expect(() => getMap('nowhere')).toThrow(/unknown map/);
  });
});
