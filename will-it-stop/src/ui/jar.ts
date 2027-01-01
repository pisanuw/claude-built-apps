/**
 * The pictures of the game's own things: a glass jar that holds exactly as many counters as its number, and the words
 * of a program with each jar's name in that jar's colour. The pictures are `aria-hidden`: the name and the number
 * stand beside each jar as text, and a sentence keeps its exact words.
 */
import { JARS } from '../core/program';
import { el } from './dom';

const NS = 'http://www.w3.org/2000/svg';

/** One size of counter: how many fit in a wide row, the radius and the steps between centres, and how many rows. */
interface Size {
  wide: number;
  r: number;
  dx: number;
  dy: number;
  rows: number;
}
const LARGE: Size = { wide: 5, r: 7.2, dx: 15.4, dy: 13.6, rows: 6 };
const SMALL: Size = { wide: 10, r: 3.6, dx: 7.8, dy: 6.9, rows: 12 };

/** How many counters lie under the rim: rows of `wide` and `wide - 1` in turn. */
const holds = (s: Size): number => Math.floor(s.rows / 2) * (2 * s.wide - 1) + (s.rows % 2) * s.wide;

/** The counters' size for a program: one size for all its jars and its whole run, by the largest start number. */
export const sizeFor = (start: readonly number[]): Size => (Math.max(...start) <= holds(LARGE) ? LARGE : SMALL);

/**
 * The centres of `n` counters, row by row from the bottom, the last row near the middle. More than the jar holds
 * (`over`): a full jar with a heap above the rim, since the picture can no longer count.
 */
export function counterSpots(n: bigint, s: Size): { spots: [number, number][]; over: boolean } {
  const full = holds(s);
  const over = n > BigInt(full);
  let left = over ? full : Number(n);
  const spots: [number, number][] = [];
  // `k` counters of a row that takes `width`: in the middle, each resting between two of the row below.
  const row = (k: number, width: number, y: number) => {
    const first = Math.floor((width - k) / 2);
    for (let i = 0; i < k; i++) spots.push([50 + (first + i - (width - 1) / 2) * s.dx, y]);
  };
  for (let r = 0; left > 0; r++) {
    const width = s.wide - (r % 2);
    row(Math.min(width, left), width, 113 - s.r - r * s.dy);
    left -= width;
  }
  // `rows` is even, so the top row under the rim is a narrow one: the heap narrows from it.
  if (over) for (let r = s.rows, k = s.wide - 2; k > 0 && r < s.rows + 2; r++, k--) row(k, k, 113 - s.r - r * s.dy);
  return { spots, over };
}

/** A jar with `n` counters, drawn in code; its colours come from the stylesheet. */
export function jarPicture(n: bigint, s: Size): SVGSVGElement {
  const node = (tag: string, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  const svg = node('svg', { viewBox: '4 10 92 109', class: 'jar-picture', 'aria-hidden': 'true', focusable: 'false' }) as SVGSVGElement;
  svg.append(node('path', { class: 'jar-glass', d: 'M18 20v6Q7 30 7 42V104Q7 117 20 117H80Q93 117 93 104V42Q93 30 82 26V20Z' }), node('path', { class: 'jar-shine', d: 'M15 46V62M15 70V74' }));
  const { spots, over } = counterSpots(n, s);
  const rim = node('rect', { class: 'jar-rim', x: 13, y: 12, width: 74, height: 8, rx: 4 });
  // The heap of a jar that is too full lies over the rim; else the rim closes the jar.
  if (over) svg.append(rim);
  for (const [cx, cy] of spots) {
    svg.append(node('circle', { class: 'counter', cx, cy, r: s.r }));
    if (s === LARGE) svg.append(node('circle', { class: 'counter-rim', cx, cy, r: s.r - 2.4 }));
  }
  // An empty jar shows the places of its first row, in outline: empty, and meant to be.
  if (n === 0n) for (const [cx, cy] of counterSpots(BigInt(s.wide), s).spots) svg.append(node('circle', { class: 'counter-none', cx, cy, r: s.r - 0.75 }));
  svg.append(node('path', { class: 'jar-line', d: 'M18 20v6Q7 30 7 42V104Q7 117 20 117H80Q93 117 93 104V42Q93 30 82 26V20' }));
  if (!over) svg.append(rim);
  return svg;
}

const NAMES = new RegExp(`\\b(${JARS.join('|')})\\b`);

/** A program's sentence, the same words, with each jar's name marked in the jar's colour. */
export const jarWords = (sentence: string): (Node | string)[] => sentence.split(NAMES).map((part, i) => (i % 2 ? el('span', { class: `jar-word jar-word-${part}` }, part) : part));
