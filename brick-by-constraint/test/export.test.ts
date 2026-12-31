/**
 * The parts list and its CSV (AC-9), and the LDraw file (AC-10): its header,
 * one type-1 line per brick, the footprint test (each line's matrix and
 * position applied to the part's nominal footprint gives exactly the brick's
 * cells), the handedness test, the name's clean-up and the golden files of
 * "Pyramid" and "Letter F", checked by hand against the LDraw file format
 * (build/DECISIONS.md, D-4).
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLayerText } from '../src/core/layer-text';
import { ALONG_X, ALONG_Y, AUTHOR, brickLine, cleanName, safeFileName, toLDraw } from '../src/core/ldraw';
import { KINDS } from '../src/core/kinds';
import { metrics } from '../src/core/metrics';
import { colour, PALETTE } from '../src/core/palette';
import { CSV_HEADER, parsePartsCsv, partsCsv, partsList, partsTotal } from '../src/core/parts';
import { buildSteps } from '../src/core/steps';
import { sortBricks, tileGreedy, type Brick } from '../src/core/tiling';
import { sampleNamed } from '../src/samples';
import { brick, randomModel, rng } from './helpers';

/** The order the file writes the bricks in: build order (AC-43), or the tiling order when something floats. */
const fileOrder = (bricks: readonly Brick[]): Brick[] => {
  const s = buildSteps(bricks);
  return s.ok ? s.steps.flatMap((st) => [...st.bricks]) : sortBricks(bricks);
};

const tiled = (name: string) => {
  const r = parseLayerText(sampleNamed(name)!.text);
  if (!r.ok) throw new Error(name);
  return tileGreedy(r.model);
};

describe('AC-9: the parts list and its CSV', () => {
  const bricks: Brick[] = [
    brick(0, 0, 0, 4, 2, 5), // 2x4 red
    brick(0, 2, 0, 2, 4, 2), // 2x4 white
    brick(4, 0, 0, 2, 2, 5), // 2x2 red
    brick(4, 2, 0, 1, 4, 5), // 1x4 red
    brick(5, 2, 0, 1, 1, 1), // 1x1 black
    brick(5, 3, 0, 1, 1, 1), // 1x1 black
    brick(0, 0, 1, 4, 2, 2), // 2x4 white
  ];

  it('one row per kind and colour, with part number, description, colour name and code and count, by area, then part number, then colour code', () => {
    expect(partsList(bricks)).toEqual([
      { part: '3001', description: 'Brick 2 x 4', colour: 'Red', colourCode: 4, count: 1 },
      { part: '3001', description: 'Brick 2 x 4', colour: 'White', colourCode: 15, count: 2 },
      // Area 4: 2x2 (3003) before 1x4 (3010).
      { part: '3003', description: 'Brick 2 x 2', colour: 'Red', colourCode: 4, count: 1 },
      { part: '3010', description: 'Brick 1 x 4', colour: 'Red', colourCode: 4, count: 1 },
      { part: '3005', description: 'Brick 1 x 1', colour: 'Black', colourCode: 0, count: 2 },
    ]);
    expect(partsTotal(partsList(bricks))).toBe(metrics(bricks).brickCount);
  });

  it('area ties go to the part number: 1x6 (3009) after 2x3 (3002), 1x8 (3008) after 2x4 (3001)', () => {
    const rows = partsList([brick(0, 0, 0, 6, 1), brick(0, 1, 0, 3, 2), brick(0, 3, 0, 8, 1), brick(0, 4, 0, 4, 2)]);
    expect(rows.map((r) => r.part)).toEqual(['3001', '3008', '3002', '3009']);
  });

  it('the CSV has the header and one row per group, ends lines with CRLF, and parses back to the same rows', () => {
    const rows = partsList(bricks);
    const csv = partsCsv(rows);
    expect(csv.split('\r\n')[0]).toBe('part,description,colour,colour_code,count');
    expect(CSV_HEADER).toBe('part,description,colour,colour_code,count');
    expect(csv.split('\r\n')).toHaveLength(rows.length + 2);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.split('\r\n')[1]).toBe('3001,Brick 2 x 4,Red,4,1');
    expect(parsePartsCsv(csv)).toEqual(rows);
    // 300 random tilings round-trip too, and their totals are the brick counts.
    const r = rng(9);
    for (let i = 0; i < 300; i += 1) {
      const m = randomModel(r);
      const b = tileGreedy(m);
      const p = partsList(b);
      expect(parsePartsCsv(partsCsv(p))).toEqual(p);
      expect(partsTotal(p)).toBe(b.length);
    }
  });

  it('the CSV parser takes quoted fields and LF lines, and refuses a file that is not a parts list', () => {
    expect(parsePartsCsv('part,description,colour,colour_code,count\n"3001","Brick ""2"" x 4, big",Red,4,1')).toEqual([
      { part: '3001', description: 'Brick "2" x 4, big', colour: 'Red', colourCode: 4, count: 1 },
    ]);
    expect(partsCsv([{ part: '1', description: 'a, "b"', colour: 'c', colourCode: 0, count: 1 }])).toContain('"a, ""b"""');
    expect(() => parsePartsCsv('name,count\nx,1\n')).toThrow('Not a parts list');
    expect(() => parsePartsCsv('part,description,colour,colour_code,count\n1,2\n')).toThrow('Not a parts list');
    expect(() => parsePartsCsv('')).toThrow('Not a parts list');
  });

  it('the golden CSV of "Pyramid"', () => {
    expect(partsCsv(partsList(tiled('Pyramid')))).toBe(fs.readFileSync('test/golden/pyramid-parts.csv', 'utf8'));
  });
});

/** The type-1 lines of a file, read back. */
function typeOne(file: string) {
  return file
    .split('\r\n')
    .filter((l) => l.startsWith('1 '))
    .map((l) => {
      const f = l.split(' ');
      const n = f.slice(1, 14).map(Number);
      return { code: n[0], pos: n.slice(1, 4), m: n.slice(4, 13), part: f[14] };
    });
}

/** The cells a type-1 line covers: the part's nominal footprint (long side along X, short along Z, Y 0 to 24), moved by its matrix and position. */
function cellsOf(line: ReturnType<typeof typeOne>[number]): string[] {
  const kind = KINDS.find((k) => `${k.part}.dat` === line.part)!;
  const lx = 10 * kind.long;
  const lz = 10 * kind.short;
  const corners = [-1, 1].flatMap((sx) => [0, 24].flatMap((y) => [-1, 1].map((sz) => [sx * lx, y, sz * lz])));
  const world = corners.map(([x, y, z]) => [0, 1, 2].map((r) => line.m[3 * r] * x + line.m[3 * r + 1] * y + line.m[3 * r + 2] * z + line.pos[r]));
  const lo = [0, 1, 2].map((k) => Math.min(...world.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...world.map((p) => p[k])));
  // LDraw's X and Z are 20 units a cell; Y is 24 a layer, going down: layer z spans Y from -24(z + 1) to -24z.
  expect(hi[1] - lo[1]).toBe(24);
  const z = -hi[1] / 24;
  const out: string[] = [];
  for (let X = lo[0]; X < hi[0]; X += 20) for (let Z = lo[2]; Z < hi[2]; Z += 20) out.push(`${X / 20},${Z / 20},${z}`);
  return out.sort();
}
const cellsOfBrick = (b: Brick) => {
  const out: string[] = [];
  for (let x = b.x; x < b.x + b.w; x += 1) for (let y = b.y; y < b.y + b.d; y += 1) out.push(`${x},${y},${b.z}`);
  return out.sort();
};
const det = (m: number[]) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);

describe('AC-10: the LDraw file', () => {
  it('starts with the name, the file name and the author, then one type-1 line per brick with its colour, ending every line with CRLF', () => {
    const bricks = tiled('Mushroom');
    const file = toLDraw(bricks, 'Mushroom');
    const lines = file.split('\r\n');
    expect(lines.slice(0, 3)).toEqual(['0 Mushroom', '0 Name: Mushroom.ldr', `0 Author: ${AUTHOR}`]);
    expect(AUTHOR).toBe('Brick by Constraint');
    expect(file.endsWith('\r\n')).toBe(true);
    expect(file.endsWith('\r\n\r\n')).toBe(false);
    expect(file.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    const ones = typeOne(file);
    expect(ones).toHaveLength(bricks.length);
    // In build order from M3 (AC-43), each with its brick's colour.
    const order = fileOrder(bricks);
    ones.forEach((l, i) => expect(l.code).toBe(colour(order[i].c).code));
  });

  it('applying each line to the part\'s nominal footprint gives exactly the brick\'s cells (300 random tilings and every kind in both orientations)', () => {
    const r = rng(10);
    const all: Brick[][] = [KINDS.flatMap((k, i) => [brick(0, 3 * i, 0, k.long, k.short), brick(20, 3 * i, 1, k.short, k.long)])];
    for (let i = 0; i < 300; i += 1) all.push(tileGreedy(randomModel(r)));
    for (const bricks of all) {
      const order = fileOrder(bricks);
      typeOne(toLDraw(bricks, 'x')).forEach((l, i) => expect(cellsOf(l)).toEqual(cellsOfBrick(order[i])));
    }
  });

  it('every matrix is a turn (determinant 1), and the map from a cell to LDraw has a positive determinant, so the file is not a mirror image', () => {
    expect(det([...ALONG_X])).toBe(1);
    expect(det([...ALONG_Y])).toBe(1);
    // The positions of a 1x1 at the origin and one step along x, y and z give the map's linear part as columns.
    const pos = (b: Brick) => typeOne(`${brickLine(b)}\r\n`)[0].pos;
    const o = pos(brick(0, 0, 0, 1, 1));
    const cols = [brick(1, 0, 0, 1, 1), brick(0, 1, 0, 1, 1), brick(0, 0, 1, 1, 1)].map((b) => pos(b).map((v, k) => v - o[k]));
    const linear = [0, 1, 2].flatMap((row) => cols.map((c) => c[row]));
    expect(linear).toEqual([20, 0, 0, 0, 0, -24, 0, 20, 0]);
    // Both frames are right-handed (the model's is MagicaVoxel's; LDraw's has -Y up), so a positive determinant keeps the handedness.
    expect(det(linear)).toBe(9600);
    // Up in the model is -Y in LDraw.
    expect(cols[2][1]).toBeLessThan(0);
  });

  it('a brick whose long side runs along y turns a quarter; along x, and a square, keep the identity', () => {
    expect(brickLine(brick(0, 0, 0, 1, 4))).toBe('1 0 10 -24 40 0 0 -1 0 1 0 1 0 0 3010.dat');
    expect(brickLine(brick(0, 0, 0, 4, 1))).toBe('1 0 40 -24 10 1 0 0 0 1 0 0 0 1 3010.dat');
    expect(brickLine(brick(2, 3, 4, 2, 2, 16))).toBe(`1 ${PALETTE[15].code} 60 -120 80 1 0 0 0 1 0 0 0 1 3003.dat`);
    expect(() => brickLine(brick(0, 0, 0, 5, 1))).toThrow(/Not a brick kind/);
  });

  it('takes control characters out of the name, so a name with a line break and a type-1 line adds no brick', () => {
    const bricks = tiled('Pyramid');
    const evil = 'Castle\r\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat';
    const file = toLDraw(bricks, evil);
    expect(typeOne(file)).toHaveLength(metrics(bricks).brickCount);
    expect(file.split('\r\n')[0]).toBe('0 Castle1 4 0 0 0 1 0 0 0 1 0 0 0 1 3001.dat');
    expect(cleanName('a\u0000b\u001fc\u007fd\u0085e f g\th')).toBe('abcdefgh');
    expect(toLDraw(bricks, '\n\t').split('\r\n')[0]).toBe('0 Model');
  });

  it('the file name is the name made safe: letters, digits and dashes, at most 40 characters, "model" if empty', () => {
    expect(safeFileName('Letter F')).toBe('Letter-F');
    expect(safeFileName('  My  castle!! (v2) ')).toBe('My-castle-v2');
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFileName('Château été')).toBe('Ch-teau-t');
    expect(safeFileName('')).toBe('model');
    expect(safeFileName('!!!')).toBe('model');
    expect(safeFileName('a'.repeat(50))).toHaveLength(40);
    expect(safeFileName(`${'a'.repeat(39)} b`)).toBe('a'.repeat(39));
    expect(toLDraw([brick(0, 0, 0, 1, 1)], 'Tower / 2').split('\r\n')[1]).toBe('0 Name: Tower-2.ldr');
  });

  it('"Pyramid" and "Letter F" (the chiral sample) equal their golden files', () => {
    expect(toLDraw(tiled('Pyramid'), 'Pyramid')).toBe(fs.readFileSync('test/golden/pyramid.ldr', 'utf8'));
    const f = toLDraw(tiled('Letter F'), 'Letter F');
    expect(f).toBe(fs.readFileSync('test/golden/letter-f.ldr', 'utf8'));
    // A mirror image of Letter F (x reflected) gives another file: the golden file would catch a flipped frame.
    const mirrored = tiled('Letter F').map((b) => ({ ...b, x: 4 - b.x - b.w }));
    expect(toLDraw(mirrored, 'Letter F')).not.toBe(f);
  });
});
