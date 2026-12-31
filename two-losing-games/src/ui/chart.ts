/**
 * The chart (AC-10): an inline SVG of the average lines, each told apart by colour, dash and a text label in the
 * legend, and a table of the same lines at turns 0, 250, 500, 750 and 1,000, shown on request. Colours are CSS custom
 * properties, so the chart follows the theme without being drawn again (AC-40).
 */
import { chartLines, TABLE_TURNS, tableValue, ticks, verticalRange, type ChartLine, type ChartRuns, type LineRole } from '../core/chart';
import { el, svg } from './dom';

export const W = 420;
export const H = 250;
const M = { left: 50, right: 12, top: 10, bottom: 38 };

export const LINE_STYLE: Record<LineRole, { cls: string; dash: string | null; width: number }> = {
  A: { cls: 'line-a', dash: '9 5', width: 2.5 },
  B: { cls: 'line-b', dash: '2 4', width: 2.5 },
  previous: { cls: 'line-previous', dash: '12 4 3 4', width: 2.5 },
  current: { cls: 'line-current', dash: null, width: 3.5 },
  seeing: { cls: 'line-seeing', dash: '1 3 7 3', width: 3 },
};

/** A line's short name, for the table's header and the chart's name. */
export function lineName(line: ChartLine): string {
  return line.role === 'seeing' ? 'Sees the dial' : line.pattern;
}

/** The legend's words for a line. */
export function lineLabel(line: ChartLine): string {
  switch (line.role) {
    case 'A':
      return 'A: game A alone';
    case 'B':
      return 'B: game B alone';
    case 'current':
      return `${line.pattern}: this run`;
    case 'seeing':
      return 'Sees the dial: A on a multiple of 3, B otherwise';
    default:
      return `${line.pattern}: the run before`;
  }
}

export interface Chart {
  root: HTMLElement;
  /** The row of buttons under the chart, where the page adds its own. */
  tools: HTMLElement;
  /** Draws the lines, and the single players' thin lines when given (AC-18); the table keeps its open or closed state. */
  draw(runs: ChartRuns, singles?: number[][]): ChartLine[];
  /** Takes every line, label and number out (a change of person, AC-30). */
  clear(): void;
}

export function createChart(): Chart {
  const plot = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'chart-svg', focusable: 'false' });
  const legend = el('ul', { class: 'legend', 'aria-label': 'Lines on the chart' });
  const tableId = 'chart-table';
  const toggle = el('button', { type: 'button', class: 'secondary', 'aria-expanded': 'false', 'aria-controls': tableId }, 'Show the numbers');
  const table = el('table', { class: 'chart-table' });
  // A wrapper that scrolls sideways on its own, so long patterns never widen the page (R1.1-3); focusable and named, so
  // the keyboard can scroll it.
  const tableWrap = el('div', { id: tableId, class: 'table-wrap', role: 'region', 'aria-label': 'The numbers of the chart', tabindex: 0, hidden: true }, table);
  toggle.addEventListener('click', () => {
    const open = tableWrap.hidden;
    tableWrap.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Hide the numbers' : 'Show the numbers';
  });
  const tools = el('div', { class: 'chart-tools' }, toggle);
  const root = el('figure', { class: 'chart' }, plot, legend, tools, tableWrap);

  const draw: Chart['draw'] = (runs, singles = []) => {
    const lines = chartLines(runs);
    // The thin lines widen the range to hold them (AC-18).
    const { low, high } = verticalRange([...lines.map((l) => l.average), ...singles]);
    const turns = Math.max(...lines.map((l) => l.average.length - 1));
    const x = (t: number) => M.left + ((W - M.left - M.right) * t) / turns;
    const y = (v: number) => M.top + ((H - M.top - M.bottom) * (high - v)) / (high - low);

    plot.replaceChildren();
    const grid = svg('g', { class: 'grid', 'aria-hidden': 'true' });
    for (const v of ticks(low, high)) {
      grid.append(
        svg('line', { x1: M.left, x2: W - M.right, y1: y(v).toFixed(1), y2: y(v).toFixed(1), class: v === 100 ? 'grid-start' : 'grid-line' }),
        svg('text', { x: M.left - 6, y: (y(v) + 4).toFixed(1), 'text-anchor': 'end', class: 'tick' }, String(v)),
      );
    }
    for (const t of TABLE_TURNS) {
      const tx = x(Math.round((t * turns) / 1000));
      grid.append(svg('text', { x: tx.toFixed(1), y: H - M.bottom + 16, 'text-anchor': t === 0 ? 'start' : t === 1000 ? 'end' : 'middle', class: 'tick' }, t.toLocaleString('en-US')));
    }
    grid.append(svg('text', { x: (M.left + W - M.right) / 2, y: H - 4, 'text-anchor': 'middle', class: 'axis-label' }, 'Turns'));
    const midY = (M.top + H - M.bottom) / 2;
    grid.append(svg('text', { x: 12, y: midY, 'text-anchor': 'middle', transform: `rotate(-90 12 ${midY})`, class: 'axis-label' }, 'Chips'));
    plot.append(grid);

    // The single players first, under the average lines: thin, plain, unlabelled (AC-18's sentence names them).
    for (const one of singles) {
      const pts: string[] = [];
      for (let t = 0; t <= turns; t += 4) pts.push(`${x(t).toFixed(1)},${y(one[t]).toFixed(1)}`);
      if (turns % 4 !== 0) pts.push(`${x(turns).toFixed(1)},${y(one[turns]).toFixed(1)}`);
      plot.append(svg('polyline', { points: pts.join(' '), class: 'line line-single', 'stroke-width': 1, fill: 'none', 'data-role': 'single' }));
    }

    for (const line of lines) {
      const pts: string[] = [];
      for (let t = 0; t <= turns; t += 4) pts.push(`${x(t).toFixed(1)},${y(line.average[t]).toFixed(1)}`);
      if (turns % 4 !== 0) pts.push(`${x(turns).toFixed(1)},${y(line.average[turns]).toFixed(1)}`);
      const st = LINE_STYLE[line.role];
      plot.append(
        svg('polyline', {
          points: pts.join(' '),
          class: `line ${st.cls}`,
          'stroke-width': st.width,
          'stroke-dasharray': st.dash,
          fill: 'none',
          'data-pattern': line.pattern,
          'data-role': line.role,
        }),
      );
    }
    const end = (l: ChartLine) => l.average[l.average.length - 1].toFixed(1);
    plot.setAttribute(
      'aria-label',
      `Average chips over ${turns.toLocaleString('en-US')} turns, all starting at 100: ${lines.map((l) => `${lineName(l)} ends at ${end(l)}`).join('; ')}.${singles.length > 0 ? ` With ${singles.length} single players.` : ''}`,
    );

    legend.replaceChildren(
      ...lines.map((l) => {
        const st = LINE_STYLE[l.role];
        const swatch = svg(
          'svg',
          { viewBox: '0 0 36 12', width: 36, height: 12, 'aria-hidden': 'true', focusable: 'false' },
          svg('line', { x1: 1, y1: 6, x2: 35, y2: 6, class: `line ${st.cls}`, 'stroke-width': st.width, 'stroke-dasharray': st.dash }),
        );
        return el('li', { 'data-role': l.role }, swatch, ' ', lineLabel(l));
      }),
    );

    table.replaceChildren(
      el('caption', {}, 'Average chips of each line at five turns'),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Turn'), ...lines.map((l) => el('th', { scope: 'col' }, lineName(l))))),
      el(
        'tbody',
        {},
        ...TABLE_TURNS.map((t) =>
          el('tr', {}, el('th', { scope: 'row' }, t.toLocaleString('en-US')), ...lines.map((l) => el('td', {}, tableValue(l.average, Math.round((t * turns) / 1000))))),
        ),
      ),
    );
    return lines;
  };

  const clear = () => {
    plot.replaceChildren();
    plot.removeAttribute('aria-label');
    legend.replaceChildren();
    table.replaceChildren();
  };

  return { root, tools, draw, clear };
}
