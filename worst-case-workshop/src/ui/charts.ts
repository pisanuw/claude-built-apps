/**
 * The size page's two pictures (AC-29), drawn as inline SVG: the chart of the four series over the six sizes, and the
 * dot plot of the adversary's arrangement. Colours come from the stylesheet's tokens through classes, so a change of
 * theme redraws both at once; series are also told apart by their dash pattern and marker shape.
 */
import type { ScaleRow } from '../core/scale';
import { formatCount, SCALE } from './states';

const NS = 'http://www.w3.org/2000/svg';

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: (Node | string)[]): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const c of children) e.append(c);
  return e;
}

/** The chart's y axis: logarithmic from 50 to 300,000, ticks at the powers of ten between. */
export const Y_MIN = 50;
export const Y_MAX = 300_000;
export const Y_TICKS = [100, 1_000, 10_000, 100_000];

/** The four series, in the table's order, each with its own dash pattern and marker shape. */
export const SERIES = [
  { key: 'sorted', name: SCALE.columns[0], dash: '', marker: 'circle' },
  { key: 'average', name: SCALE.columns[1], dash: '6 4', marker: 'square' },
  { key: 'adversary', name: SCALE.columns[2], dash: '2 3', marker: 'triangle' },
  { key: 'most', name: SCALE.columns[3], dash: '10 3 2 3', marker: 'diamond' },
] as const;
export type SeriesKey = (typeof SERIES)[number]['key'];

const W = 400;
const H = 260;
const M = { left: 54, right: 12, top: 26, bottom: 40 };
const PW = W - M.left - M.right;
const PH = H - M.top - M.bottom;

/** A marker of the given shape centred on (x, y), 8 units across. */
export function marker(shape: string, x: number, y: number): SVGElement {
  const r = 4;
  if (shape === 'circle') return svg('circle', { cx: x, cy: y, r });
  if (shape === 'square') return svg('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r });
  if (shape === 'triangle') return svg('polygon', { points: `${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}` });
  return svg('polygon', { points: `${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}` });
}

const yOf = (v: number): number => M.top + ((Math.log10(Y_MAX) - Math.log10(v)) / (Math.log10(Y_MAX) - Math.log10(Y_MIN))) * PH;

/** The value a series takes in a row (the average rounded, as the tables show it). */
export const valueOf = (row: ScaleRow, key: SeriesKey): number => (key === 'average' ? Math.round(row.average) : row[key]);

/** AC-29: the four series over the sizes, evenly spaced, on a log axis. */
export function sizeChart(rows: ScaleRow[]): SVGSVGElement {
  const xOf = (i: number) => M.left + ((i + 0.5) * PW) / rows.length;
  const grid = Y_TICKS.map((t) =>
    svg(
      'g',
      { class: 'tick' },
      svg('line', { class: 'grid', x1: M.left, x2: W - M.right, y1: yOf(t), y2: yOf(t) }),
      svg('text', { class: 'axis-label', x: M.left - 6, y: yOf(t) + 4, 'text-anchor': 'end' }, formatCount(t)),
    ),
  );
  const xLabels = rows.map((row, i) => svg('text', { class: 'axis-label', x: xOf(i), y: H - M.bottom + 16, 'text-anchor': 'middle' }, formatCount(row.n)));
  // The adversary is drawn last, over the most possible, which it nearly hides at this scale.
  const order = [0, 1, 3, 2];
  const lines = order.map((k) => [SERIES[k], k] as const).map(([s, k]) =>
    svg(
      'g',
      { class: `series series-${k + 1}`, 'data-series': s.key },
      svg('polyline', {
        class: 'series-line',
        points: rows.map((row, i) => `${xOf(i)},${yOf(valueOf(row, s.key))}`).join(' '),
        ...(s.dash ? { 'stroke-dasharray': s.dash } : {}),
      }),
      ...rows.map((row, i) => {
        const m = marker(s.marker, xOf(i), yOf(valueOf(row, s.key)));
        m.setAttribute('class', 'series-marker');
        return m;
      }),
    ),
  );
  return svg(
    'svg',
    { class: 'chart size-chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': SCALE.chartName },
    svg('text', { class: 'axis-title', x: M.left - 6, y: 12, 'text-anchor': 'start' }, SCALE.yTitle),
    ...grid,
    svg('line', { class: 'axis', x1: M.left, x2: W - M.right, y1: H - M.bottom, y2: H - M.bottom }),
    ...xLabels,
    svg('text', { class: 'axis-title', x: M.left + PW / 2, y: H - 6, 'text-anchor': 'middle' }, SCALE.xTitle),
    ...lines,
  );
}

/** A legend swatch: the series' line pattern with its marker in the middle. */
export function swatch(k: number): SVGSVGElement {
  const s = SERIES[k];
  const m = marker(s.marker, 14, 7);
  m.setAttribute('class', 'series-marker');
  return svg(
    'svg',
    { class: `swatch series series-${k + 1}`, viewBox: '0 0 28 14', width: 28, height: 14, 'aria-hidden': 'true' },
    svg('line', { class: 'series-line', x1: 1, x2: 27, y1: 7, y2: 7, ...(s.dash ? { 'stroke-dasharray': s.dash } : {}) }),
    m,
  );
}

/** AC-29: one dot per card of the adversary's arrangement, place across and number up. */
export function dotPlot(arrangement: number[]): SVGSVGElement {
  const n = arrangement.length;
  const xOf = (place: number) => M.left + ((place - 1) / (n - 1)) * PW;
  const yAt = (v: number) => M.top + (1 - (v - 1) / (n - 1)) * PH;
  const r = n <= 50 ? 3.5 : n <= 200 ? 2.2 : 1.3;
  const ends = (v: number) => [1, v];
  return svg(
    'svg',
    { class: 'chart dot-plot', viewBox: `0 0 ${W} ${H}`, role: 'img' },
    svg('text', { class: 'axis-title', x: M.left - 6, y: 12, 'text-anchor': 'start' }, SCALE.number),
    svg('line', { class: 'axis', x1: M.left, x2: W - M.right, y1: H - M.bottom + 6, y2: H - M.bottom + 6 }),
    svg('line', { class: 'axis', x1: M.left - 6, x2: M.left - 6, y1: M.top, y2: H - M.bottom }),
    ...ends(n).map((v) => svg('text', { class: 'axis-label', x: M.left - 10, y: yAt(v) + 4, 'text-anchor': 'end' }, formatCount(v))),
    ...ends(n).map((p) => svg('text', { class: 'axis-label', x: xOf(p), y: H - M.bottom + 22, 'text-anchor': 'middle' }, formatCount(p))),
    svg('text', { class: 'axis-title', x: M.left + PW / 2, y: H - 6, 'text-anchor': 'middle' }, SCALE.place),
    svg('g', { class: 'dots' }, ...arrangement.map((v, i) => svg('circle', { class: 'dot', cx: xOf(i + 1), cy: yAt(v), r }))),
  );
}
