// Draws the board: wires, comparators, the traced input and its outputs.
//
// Colours come only from the stylesheet's tokens, through class names
// (src/styles.css, "The board"); this module writes no colour and no
// opacity, so that AC-35's test can read every colour from the tokens.
import type { Network, Trace } from '../core/network';
import { s } from './dom';

/** Neighbouring wires are 48 CSS px apart, so a tap target of 44 px fits each (AC-15). */
export const GAP = 48;
export const TOP = 30;
/** Width of one comparator's column. */
export const COLW = 36;
/**
 * Where the wires start. The input values are not drawn here but beside the wire buttons, in the board's
 * sticky column (`inputValues`), so they stay in view when the box is scrolled to its end (milestone 5;
 * acceptance/m2.md, Observation 1).
 */
export const WIRE_X0 = 6;
const FIRST_COL = WIRE_X0 + 14;
/** Room after the wires for the outputs, their circles and "unsorted". */
export const RIGHT = 104;
/** A swap's outline reaches this far above its upper wire and below its lower one. */
export const SWAP_PAD = 14;
/**
 * Baselines of a swap's number labels: above the outline's top, and below its bottom, each with room for the
 * text's whole box (its ascent above the baseline, its descent below), not only the digits' height.
 */
export const LABEL_ABOVE = SWAP_PAD + 5;
export const LABEL_BELOW = SWAP_PAD + 15;
/** The fewest columns drawn, so a new board has room for its first comparators. */
const MIN_COLUMNS = 3;

export const wireY = (i: number) => TOP + i * GAP;
export const colX = (j: number) => FIRST_COL + COLW * j + COLW / 2;
export const boardHeight = (n: number) => TOP * 2 + (n - 1) * GAP;
/** The width the drawing needs for a network of this length (one free column after it). */
export const contentWidth = (length: number) => FIRST_COL + COLW * Math.max(length + 1, MIN_COLUMNS) + RIGHT;

/** The wire whose row holds y: every point of the board is in some wire's row. */
export function wireAtY(y: number, n: number): number {
  return Math.min(n - 1, Math.max(0, Math.round((y - TOP) / GAP)));
}

export interface BoardModel {
  readonly n: number;
  readonly network: Network;
  /** The traced input's journey (0s and 1s, or the real numbers of a sorted hole), or null. */
  readonly trace: Trace | null;
  /** The trace carries real numbers (AC-19), not 0s and 1s. */
  readonly numbers?: boolean;
  readonly solved: boolean;
  readonly chosen: number | null;
  /** The wire under the mouse, for the preview of the next comparator. */
  readonly hover: number | null;
  /** At least contentWidth(network.length); more to fill the box. */
  readonly width: number;
  /** AC-24: for each comparator, whether it does nothing; such a comparator is drawn dashed. */
  readonly idle?: readonly boolean[];
}

/**
 * The traced input's values, top to bottom, for the sticky column beside the wire buttons
 * (null when nothing is traced): what each wire carries in.
 */
export function inputValues(trace: Trace | null): readonly number[] | null {
  return trace ? trace.columns[0] : null;
}

/** Replaces the drawing inside svg. */
export function drawBoard(svg: SVGSVGElement, m: BoardModel): void {
  const { n, network, trace, width } = m;
  const height = boardHeight(n);
  const outX = width - RIGHT;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.replaceChildren();
  svg.classList.toggle('solved', m.solved);

  // x of each segment's ends: the input, each comparator's column, the output.
  const xs = [WIRE_X0, ...network.map((_, j) => colX(j)), outX];

  for (let i = 0; i < n; i++) {
    const y = wireY(i);
    svg.append(s('line', { class: 'wire', x1: WIRE_X0, y1: y, x2: outX, y2: y, 'stroke-width': 2, 'data-wire': i + 1 }));
    if (!trace) continue;
    for (let c = 0; c < xs.length - 1; c++) {
      const v = trace.columns[c][i];
      // A 1 is drawn thicker than a 0 (AC-13), as well as in its own colour; real numbers all alike.
      const kind = m.numbers ? 'number' : v ? 'one' : 'zero';
      svg.append(
        s('line', {
          class: `trace ${kind}`,
          x1: xs[c],
          y1: y,
          x2: xs[c + 1],
          y2: y,
          'stroke-width': kind === 'one' ? 7 : 3,
          'stroke-linecap': 'round',
          pathLength: 1,
          'data-col': c,
        }),
      );
    }
  }

  network.forEach(([a, b], j) => {
    const x = colX(j);
    const swapped = trace?.swaps[j] ?? false;
    const idle = m.idle?.[j] ?? false;
    const cls = `comparator${swapped ? ' swapped' : ''}${idle ? ' idle' : ''}`;
    const g = s('g', { class: cls, 'data-comparator': `${a + 1}-${b + 1}`, 'data-index': j });
    g.append(s('title', {}, `Comparator ${a + 1}-${b + 1}${swapped ? ', swapped' : ''}${idle ? ', does nothing' : ''}`));
    // A swap is marked by an outline around the comparator, not by colour alone.
    if (swapped)
      g.append(
        s('rect', { class: 'swap-mark', x: x - 12, y: wireY(a) - SWAP_PAD, width: 24, height: wireY(b) - wireY(a) + 2 * SWAP_PAD, rx: 12, 'stroke-width': 2, 'data-step': j }),
      );
    // A comparator that does nothing is dashed (AC-24): a shape, not a colour.
    g.append(
      s('line', { class: 'comp', x1: x, y1: wireY(a), x2: x, y2: wireY(b), 'stroke-width': swapped ? 4 : 2.5, 'stroke-dasharray': idle ? '6 5' : undefined }),
    );
    g.append(s('circle', { class: 'comp-dot', cx: x, cy: wireY(a), r: 5.5 }));
    g.append(s('circle', { class: 'comp-dot', cx: x, cy: wireY(b), r: 5.5 }));
    svg.append(g);
    // Real numbers: the two values a swap leaves, written just after it: the upper one above the swap's
    // outline and the lower one below it, so that a two-digit value never touches the outline (milestone 5;
    // acceptance/m2.md, Observation 2).
    if (m.numbers && trace && swapped) {
      // Centred between this column and the next, a little to the left, so a two-digit value stays clear of the next swap's outline too.
      const lx = x + COLW / 2 - 3;
      svg.append(s('text', { class: 'number-label', x: lx, y: wireY(a) - LABEL_ABOVE, 'text-anchor': 'middle', 'data-step': j }, String(trace.columns[j + 1][a])));
      svg.append(s('text', { class: 'number-label', x: lx, y: wireY(b) + LABEL_BELOW, 'text-anchor': 'middle', 'data-step': j }, String(trace.columns[j + 1][b])));
    }
  });

  if (trace) {
    const out = trace.output;
    const inOrder = [...out].sort((p, q) => p - q);
    for (let i = 0; i < n; i++) {
      const y = wireY(i);
      const ox = outX + 18;
      const wrong = out[i] !== inOrder[i];
      if (wrong) {
        svg.append(s('circle', { class: 'misplaced', cx: ox, cy: y, r: 13, 'stroke-width': 2.5, 'data-out': '' }));
        svg.append(s('text', { class: 'unsorted-label', x: ox + 18, y: y + 5, 'data-out': '' }, 'unsorted'));
      }
      svg.append(s('text', { class: 'digit output-digit', x: ox, y: y + 6, 'text-anchor': 'middle', 'data-output': i + 1, 'data-out': '' }, String(out[i])));
    }
  }

  // The chosen wire: a dot where the next comparator will go, and a dashed preview to the wire under the mouse.
  if (m.chosen !== null && m.chosen < n) {
    const x = colX(network.length);
    if (m.hover !== null && m.hover !== m.chosen && m.hover < n) {
      svg.append(s('line', { class: 'preview', x1: x, y1: wireY(m.chosen), x2: x, y2: wireY(m.hover), 'stroke-width': 2.5, 'stroke-dasharray': '5 4' }));
      svg.append(s('circle', { class: 'preview-end', cx: x, cy: wireY(m.hover), r: 6.5, 'stroke-width': 2 }));
    }
    svg.append(s('circle', { class: 'chosen-dot', cx: x, cy: wireY(m.chosen), r: 7, 'data-chosen': m.chosen + 1 }));
  }
}
