/**
 * The size page (`#/scale`; SPEC section 4, screen 3; AC-28, AC-29, milestone 4): the size slider, the table for the
 * chosen size, the sentence on what the adversary costs, the chart of all six sizes with its table for screen readers
 * and print, the dot plot of the adversary's arrangement for the chosen size, and a link back.
 *
 * The numbers are worked out in the page from the engine the first time the page opens (about 2.4 million
 * comparisons in all), then kept for the rest of the visit.
 */
import { runAdversary } from '../core/adversary';
import { costRatio, scaleRow, SIZES, type ScaleRow } from '../core/scale';
import { dotPlot, SERIES, sizeChart, swatch, valueOf } from './charts';
import { el } from './dom';
import { BACK_TO_WORKSHOP, cardsText, dotDescription, dotName, formatCount, ratioText, SCALE, NAV_MORE } from './states';

let rows: ScaleRow[] | null = null;
/** Every stop's row, worked out once. */
export const scaleRows = (): ScaleRow[] => (rows ??= SIZES.map((n) => scaleRow(n)));

const arrangements = new Map<number, number[]>();
const arrangementOf = (n: number): number[] => {
  if (!arrangements.has(n)) arrangements.set(n, runAdversary(n).arrangement);
  return arrangements.get(n)!;
};

/** One row of a table: the size, then the four series. */
const tableRow = (row: ScaleRow) =>
  el('tr', { 'data-n': String(row.n) }, el('th', { scope: 'row' }, formatCount(row.n)), ...SERIES.map((s) => el('td', {}, formatCount(valueOf(row, s.key)))));
const tableHead = () => el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, SCALE.sizeColumn), ...SCALE.columns.map((c) => el('th', { scope: 'col' }, c))));

export function mountScale(main: HTMLElement): void {
  const all = scaleRows();
  const slider = el('input', {
    type: 'range',
    id: 'size',
    min: '0',
    max: String(SIZES.length - 1),
    step: '1',
    value: '0',
  });
  // The slider's value text already says "N cards" at each move; the visible copy is not a second live region
  // (an `output` is one by default), so a move is said once (acceptance/m4.md, observation 2).
  const value = el('output', { id: 'size-value', for: 'size', 'aria-live': 'off' });
  const body = el('tbody');
  const table = el('table', { class: 'size-table', id: 'size-table' }, el('caption', { class: 'visually-hidden' }, SCALE.tableName), tableHead(), body);
  const ratio = el('p', { class: 'ratio', id: 'ratio' });
  const dotHeading = el('h3', { id: 'dot-title' }, SCALE.dotTitle);
  const dotBox = el('div', { class: 'dot-box' });
  const dotText = el('p', { class: 'dot-description', id: 'dot-description' });

  const legend = el(
    'ul',
    { class: 'legend', 'aria-hidden': 'true' },
    ...SERIES.map((s, k) => el('li', {}, swatch(k), ' ', s.name)),
  );
  const allTable = el(
    'table',
    { class: 'all-sizes', id: 'all-sizes' },
    el('caption', {}, SCALE.allTableName),
    tableHead(),
    el('tbody', {}, ...all.map(tableRow)),
  );

  main.replaceChildren(
    el('h2', {}, SCALE.title),
    el('p', { class: 'size-control' }, el('label', { for: 'size' }, SCALE.slider), ' ', slider, ' ', value),
    table,
    ratio,
    el('figure', { class: 'size-figure' }, legend, sizeChart(all), el('figcaption', {}, SCALE.caption)),
    // A table never shrinks below its content, so the box around it is what is clipped on screen.
    el('div', { class: 'all-sizes-box' }, allTable),
    el('section', { class: 'dots-section', 'aria-labelledby': 'dot-title' }, dotHeading, dotBox, dotText),
    el('nav', { class: 'more', 'aria-label': NAV_MORE }, el('a', { href: '#/' }, BACK_TO_WORKSHOP)),
  );

  function draw(): void {
    const row = all[Number(slider.value)];
    const text = cardsText(row.n);
    slider.setAttribute('aria-valuetext', text);
    value.textContent = text;
    body.replaceChildren(tableRow(row));
    ratio.textContent = ratioText(costRatio(row));
    const plot = dotPlot(arrangementOf(row.n));
    plot.setAttribute('aria-label', dotName(row.n));
    plot.setAttribute('aria-describedby', 'dot-description');
    dotBox.replaceChildren(plot);
    dotText.textContent = dotDescription(row.n);
  }

  slider.addEventListener('input', draw);
  draw();
}
