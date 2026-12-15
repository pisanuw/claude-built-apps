/**
 * p03, Seed Trays (level 2): a grid of digits 1 to 9, the number of seedlings in each cell of a set of seed trays.
 * Stage 1: the sum, over every cell equal to the highest digit in its row, of row x column x digit (from 1).
 * Stage 2: for every group of two or more touching cells (up, down, left, right) with the same digit, its size x the
 * row x the column of its top-left cell (the first row, then the first column), summed over all such groups.
 * The grid's sizes live in src/core/limits.json (`puzzles.p03`).
 */
import limits from '../core/limits.json' with { type: 'json' };
import { makeRng } from './rng';
import type { Generated, LibraryPuzzle } from './types';

const L = limits.puzzles.p03;

function parse(input: string): number[][] {
  const rows = input.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  if (rows.length === 0 || rows.some((r) => !/^[1-9]+$/.test(r) || r.length !== rows[0].length)) throw new Error('Seed Trays: the input is not a grid of digits 1 to 9');
  return rows.map((r) => [...r].map(Number));
}

function stage1(grid: number[][]): number {
  let total = 0;
  for (let r = 0; r < grid.length; r++) {
    const top = Math.max(...grid[r]);
    for (let c = 0; c < grid[r].length; c++) if (grid[r][c] === top) total += (r + 1) * (c + 1) * top;
  }
  return total;
}

function stage2(grid: number[][]): number {
  const rows = grid.length;
  const cols = grid[0].length;
  const seen = grid.map((row) => row.map(() => false));
  let total = 0;
  // Cells are visited row by row, so the first cell of a group met is its top-left cell (first row, then first column).
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (seen[r][c]) continue;
      const digit = grid[r][c];
      const stack: [number, number][] = [[r, c]];
      seen[r][c] = true;
      let size = 0;
      while (stack.length > 0) {
        const [y, x] = stack.pop() as [number, number];
        size += 1;
        for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const ny = y + dy;
          const nx = x + dx;
          if (ny >= 0 && ny < rows && nx >= 0 && nx < cols && !seen[ny][nx] && grid[ny][nx] === digit) {
            seen[ny][nx] = true;
            stack.push([ny, nx]);
          }
        }
      }
      if (size >= 2) total += size * (r + 1) * (c + 1);
    }
  }
  return total;
}

const answersOf = (grid: number[][]): string[] => [String(stage1(grid)), String(stage2(grid))];

function generate(seed: number): Generated {
  const rng = makeRng(seed);
  const rows = rng.int(L.minSide, L.maxSide);
  const cols = rng.int(L.minSide, L.maxSide);
  const grid: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) row.push(rng.int(1, 9));
    grid.push(row);
  }
  return { input: grid.map((row) => `${row.join('')}\n`).join(''), answers: answersOf(grid) };
}

const EXAMPLE = '3193\n5511\n2468\n';

export const p03: LibraryPuzzle = {
  id: 'p03',
  title: 'Seed Trays',
  level: 2,
  blurb: 'Scan a grid of seed trays for the fullest cells in each row, then find the patches of equal cells that touch.',
  concepts: ['grids', 'scanning', 'flood fill'],
  stages: [
    {
      statement: [
        'A school garden keeps its seedlings in trays laid out as a grid. Your input is the grid: one line per row, and one digit from 1 to 9 per cell, the number of seedlings in that cell.',
        'Rows are numbered from 1 at the top and columns from 1 at the left. In every row, find the highest digit of that row. Every cell holding that digit is a full cell; when a row has the highest digit more than once, each of those cells is full.',
        'For each full cell, multiply its row number, its column number and its digit. What is the sum of these products over the whole grid?',
        'Example: in the grid 3193 / 5511 / 2468, row 1\'s highest digit is 9 in column 3 (1 x 3 x 9 = 27), row 2\'s is 5 in columns 1 and 2 (2 x 1 x 5 = 10 and 2 x 2 x 5 = 20) and row 3\'s is 8 in column 4 (3 x 4 x 8 = 96). The sum is 27 + 10 + 20 + 96 = 153.',
      ].join('\n\n'),
    },
    {
      statement: [
        'The gardener now looks for patches: groups of two or more cells with the same digit, where each cell of the group touches another one above, below, to the left or to the right (corners do not count).',
        'The top-left cell of a patch is its cell in the highest row, and of those the one furthest to the left. For each patch, multiply its number of cells by the row and the column of its top-left cell. What is the sum of these products over all the patches?',
        'Example: in the same grid there are two patches. The two 5s of row 2 start at row 2, column 1 (2 x 2 x 1 = 4). The two 1s at the end of row 2 start at row 2, column 3 (2 x 2 x 3 = 12); the 1 in row 1, column 2 is not in that patch, because it touches only a 3, a 9 and the 5 below it. The sum is 4 + 12 = 16.',
      ].join('\n\n'),
    },
  ],
  example: { input: EXAMPLE, answers: ['153', '16'] },
  originality: {
    what: 'A grid of digits: weight the largest cells of each row by their position, then find the connected patches of equal digits and weight each by its size and its top-left corner.',
    nearest: 'Flood-fill and "count the islands" exercises on a grid, and row-maximum scans.',
    differs: 'Patches are of any equal digit rather than land and water, single cells do not count, each patch is scored by size times the position of its top-left cell so the answer depends on finding each patch exactly once, and every player gets their own grid of six to twelve rows and columns.',
  },
  maxInput: { lines: L.maxLines, bytes: L.maxBytes },
  generate,
  solve: (input) => answersOf(parse(input)),
};
