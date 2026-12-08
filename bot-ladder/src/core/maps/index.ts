/**
 * The maps (AC-23, and AC-84's "Ore rush", which came with the hub's milestone 4). A map file is a grid of rows: '.' open ground, '#' wall,
 * 'o' an ore node, 'A' and 'B' the two bases. Maps are mirror-symmetric under a
 * 180-degree rotation, so either side starts with the same distances.
 */
import openField from './open-field.json' with { type: 'json' };
import corridor from './corridor.json' with { type: 'json' };
import oreRush from './ore-rush.json' with { type: 'json' };

export interface MapFile {
  id: string;
  name: string;
  width: number;
  height: number;
  rows: string[];
}

export interface Point {
  x: number;
  y: number;
}

export interface GameMap {
  id: string;
  name: string;
  width: number;
  height: number;
  /** 1 where a wall stands, row-major (index y * width + x). */
  walls: Uint8Array;
  bases: [Point, Point];
  nodes: Point[];
  /** The file's canonical JSON: the map's part of rulesSha256. */
  text: string;
}

export const MAP_FILES: readonly MapFile[] = [openField, corridor, oreRush];
export const MAP_IDS: readonly string[] = MAP_FILES.map((m) => m.id);

export function parseMap(file: MapFile): GameMap {
  const { width, height, rows } = file;
  if (rows.length !== height || rows.some((r) => r.length !== width)) throw new Error(`map ${file.id}: rows do not match ${width}x${height}`);
  const walls = new Uint8Array(width * height);
  let a: Point | null = null;
  let b: Point | null = null;
  const nodes: Point[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = rows[y][x];
      if (c === '#') walls[y * width + x] = 1;
      else if (c === 'o') nodes.push({ x, y });
      else if (c === 'A') a = { x, y };
      else if (c === 'B') b = { x, y };
      else if (c !== '.') throw new Error(`map ${file.id}: unknown cell ${JSON.stringify(c)} at ${x},${y}`);
    }
  }
  if (!a || !b) throw new Error(`map ${file.id}: needs bases A and B`);
  return { id: file.id, name: file.name, width, height, walls, bases: [a, b], nodes, text: JSON.stringify(file) };
}

const cache = new Map<string, GameMap>();

export function getMap(id: string): GameMap {
  let m = cache.get(id);
  if (!m) {
    const file = MAP_FILES.find((f) => f.id === id);
    if (!file) throw new Error(`unknown map ${JSON.stringify(id)}`);
    m = parseMap(file);
    cache.set(id, m);
  }
  return m;
}
