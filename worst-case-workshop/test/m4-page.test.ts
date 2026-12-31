// @vitest-environment jsdom
/**
 * Milestone 4 on the page, under jsdom: AC-28 (the size page, its slider, the table for the chosen size and the
 * sentence on what the adversary costs) and AC-29 (the chart, the table of all six sizes, the dot plot and its
 * description). e2e/m4.spec.ts does the same in Chromium, with the keys, the theme switch and the phone width.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAdversary } from '../src/core/adversary';
import { SIZES } from '../src/core/scale';
import { mountApp, routeOf, type App } from '../src/ui/app';
import { SERIES, Y_MAX, Y_MIN } from '../src/ui/charts';
import { scaleRows } from '../src/ui/scale-view';
import { dotDescription } from '../src/ui/states';

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const css = fs.readFileSync('src/styles.css', 'utf8');

const TABLE: Record<number, string[]> = {
  20: ['20', '68', '81', '118', '127'],
  50: ['50', '229', '273', '673', '697'],
  100: ['100', '552', '660', '2,598', '2,647'],
  200: ['200', '1,297', '1,549', '10,198', '10,297'],
  500: ['500', '3,986', '4,617', '62,998', '63,247'],
  1000: ['1,000', '8,963', '10,479', '250,998', '251,497'],
};
const RATIO: Record<number, string> = { 20: '1.7', 50: '2.9', 100: '4.7', 200: '7.9', 500: '15.8', 1000: '28.0' };

let app: App | null = null;
const main = () => document.getElementById('main')!;
const open = () => {
  document.body.innerHTML = bodyHtml;
  history.replaceState(null, '', '#/scale');
  app = mountApp(main(), { store: null, clipboard: null });
};
const slider = () => main().querySelector<HTMLInputElement>('input[type="range"]')!;
const setStop = (i: number) => {
  slider().value = String(i);
  slider().dispatchEvent(new Event('input', { bubbles: true }));
};
/**
 * The arrangement a dot-plot sentence describes, built only from the numbers the sentence writes (R4.1-1): place 1
 * holds A; places B to C hold the even numbers D to E; place F holds G; places H to I hold J and the odd numbers to K;
 * the last two places hold L and M.
 */
function arrangementFromSentence(sentence: string): number[] {
  const m = sentence
    .replace(/(\d),(\d)/g, '$1$2')
    .match(
      /^Place 1 holds (\d+), places 2 to (\d+) hold the even numbers (\d+) to (\d+), place (\d+) holds (\d+), places (\d+) to (\d+) hold (\d+) and the odd numbers to (\d+), and the last two places hold (\d+) and (\d+)\.$/,
    );
  if (!m) throw new Error(`not the dot plot's sentence: ${sentence}`);
  const [first, evenTo, evenFrom, evenLast, mid, midValue, oddFrom, oddTo, oddFirst, oddLast, last1, last2] = m.slice(1).map(Number);
  const out: number[] = [first];
  for (let v = evenFrom; v <= evenLast; v += 2) out.push(v);
  expect(out.length, 'places 2 to the even numbers\' end').toBe(evenTo);
  expect(out.length + 1, 'the middle place').toBe(mid);
  out.push(midValue);
  expect(out.length + 1, 'the odd numbers start').toBe(oddFrom);
  out.push(oddFirst);
  for (let v = 5; v <= oddLast; v += 2) out.push(v);
  expect(out.length, 'the odd numbers end').toBe(oddTo);
  out.push(last1, last2);
  return out;
}

const cells = (row: Element) => [...row.children].map((c) => c.textContent);
const num = (s: string | null) => Number(s);

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  app?.destroy();
  app = null;
  history.replaceState(null, '', '/');
});

describe('AC-28 the size page', () => {
  it('the workshop links to it as "What happens with 1,000 cards?", and #/scale is its route', () => {
    document.body.innerHTML = bodyHtml;
    history.replaceState(null, '', '#/');
    app = mountApp(main(), { store: null, clipboard: null });
    const link = [...main().querySelectorAll('nav.more a')].find((a) => a.textContent === 'What happens with 1,000 cards?')!;
    expect(link.getAttribute('href')).toBe('#/scale');
    // The workshop's links, in section 4's order.
    expect([...main().querySelectorAll('nav.more a')].map((a) => a.textContent)).toEqual(['Watch the adversary', 'What happens with 1,000 cards?', 'How it works']);
    expect(routeOf('#/scale')).toBe('scale');
    history.replaceState(null, '', '#/scale');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(app.route()).toBe('scale');
    expect(main().querySelector('h2')!.textContent).toBe('What happens with 1,000 cards?');
    expect(main().querySelector('nav.more a')!.getAttribute('href')).toBe('#/');
  });

  it('the slider has the six stops, a label, and the value text "N cards", starting at 20', () => {
    open();
    const s = slider();
    expect([s.min, s.max, s.step, s.value]).toEqual(['0', '5', '1', '0']);
    expect(main().querySelector(`label[for="${s.id}"]`)!.textContent).toBe('Size');
    expect(s.getAttribute('aria-valuetext')).toBe('20 cards');
    expect(main().querySelector('#size-value')!.textContent).toBe('20 cards');
    setStop(5);
    expect(s.getAttribute('aria-valuetext')).toBe('1,000 cards');
    expect(main().querySelector('#size-value')!.textContent).toBe('1,000 cards');
  });

  it('at each stop the table shows exactly that size\'s four numbers, and the sentence what the adversary costs', () => {
    open();
    const table = main().querySelector('#size-table')!;
    expect(cells(table.querySelector('thead tr')!)).toEqual(['Cards', 'Sorted', 'Average of 200 shuffles', 'Adversary', 'Most possible']);
    SIZES.forEach((n, i) => {
      setStop(i);
      const rows = table.querySelectorAll('tbody tr');
      expect(rows, String(n)).toHaveLength(1);
      expect(cells(rows[0]), String(n)).toEqual(TABLE[n]);
      expect(main().querySelector('#ratio')!.textContent, String(n)).toBe(`The adversary costs ${RATIO[n]} times as much as sorted order.`);
    });
  });
});

describe('AC-29 the chart, the table of all sizes, and the dot plot', () => {
  const chart = () => main().querySelector<SVGSVGElement>('svg.size-chart')!;
  const axisLabels = () => [...chart().querySelectorAll('text.axis-label')];

  it('the chart: four series over the six sizes, evenly spaced, on a log axis from 50 to 300,000 with ticks at 100 to 100,000', () => {
    open();
    expect(chart().getAttribute('role')).toBe('img');
    expect(chart().getAttribute('aria-label')).toContain('Comparisons at every size');
    const ticks = [...chart().querySelectorAll('.tick text')];
    expect(ticks.map((t) => t.textContent)).toEqual(['100', '1,000', '10,000', '100,000']);
    // Each decade is the same height: a logarithmic axis.
    const tickY = [...chart().querySelectorAll('.tick line')].map((l) => num(l.getAttribute('y1')));
    const steps = tickY.slice(1).map((y, i) => tickY[i] - y);
    for (const d of steps) expect(d).toBeCloseTo(steps[0], 6);
    const xs = axisLabels().filter((t) => !t.closest('.tick'));
    expect(xs.map((t) => t.textContent)).toEqual(['20', '50', '100', '200', '500', '1,000']);
    const xPos = xs.map((t) => num(t.getAttribute('x')));
    const gaps = xPos.slice(1).map((x, i) => x - xPos[i]);
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0], 6);
    // The axis runs from 50 to 300,000: from y of 100 and 1,000 work out where 50 and 300,000 sit, and read each
    // point's value back from its height.
    const decade = steps[0];
    const yOf = (v: number) => tickY[0] - (Math.log10(v) - 2) * decade;
    // The bottom axis is at 50, and 300,000 is the top of the plot, below the axis title.
    expect(num(chart().querySelector('line.axis')!.getAttribute('y1'))).toBeCloseTo(yOf(Y_MIN), 6);
    expect(yOf(Y_MAX)).toBeGreaterThan(num(chart().querySelector('text.axis-title')!.getAttribute('y')));
    expect(yOf(Y_MAX)).toBeLessThan(yOf(100_000));
    expect([Y_MIN, Y_MAX]).toEqual([50, 300_000]);
    const groups = [...chart().querySelectorAll('g.series')];
    expect(groups.map((g) => g.getAttribute('data-series')).sort()).toEqual(['adversary', 'average', 'most', 'sorted']);
    const column: Record<string, number> = { sorted: 1, average: 2, adversary: 3, most: 4 };
    for (const g of groups) {
      const key = g.getAttribute('data-series')!;
      const points = g.querySelector('polyline')!.getAttribute('points')!.split(' ').map((p) => p.split(',').map(Number));
      expect(points, key).toHaveLength(6);
      points.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(xPos[i], 6);
        const value = Number(TABLE[SIZES[i]][column[key]].replace(/,/g, ''));
        expect(10 ** (2 + (tickY[0] - y) / decade), `${key} at ${SIZES[i]}`).toBeCloseTo(value, 0);
      });
      expect(g.querySelectorAll('.series-marker'), key).toHaveLength(6);
    }
  });

  it('tells the series apart by line style and marker as well as colour, with a legend', () => {
    open();
    const groups = SERIES.map((s) => chart().querySelector(`g[data-series="${s.key}"]`)!);
    const dashes = groups.map((g) => g.querySelector('polyline')!.getAttribute('stroke-dasharray') ?? '');
    expect(new Set(dashes).size).toBe(4);
    const shapes = groups.map((g) => {
      const m = g.querySelector('.series-marker')!;
      return m.tagName === 'polygon' ? `polygon ${m.getAttribute('points')!.split(' ').length}` : m.tagName;
    });
    expect(new Set(shapes).size).toBe(4);
    expect([...main().querySelectorAll('.legend li')].map((li) => li.textContent!.trim())).toEqual(['Sorted', 'Average of 200 shuffles', 'Adversary', 'Most possible']);
    // Colour by class from the theme's tokens, so a theme change recolours the chart at once.
    for (let k = 1; k <= 4; k++) {
      expect(groups[k - 1].getAttribute('class')).toContain(`series-${k}`);
      expect(css).toContain(`.series-${k} .series-line { stroke: var(--series-${k}); }`);
      expect(css).toContain(`.series-${k} .series-marker { fill: var(--series-${k}); }`);
    }
    expect(main().querySelector('figure figcaption')!.textContent).toBe('At this scale the adversary and the most possible nearly coincide.');
  });

  it('the same numbers in a table of all six sizes, for screen readers and print', () => {
    open();
    const all = main().querySelector('#all-sizes')!;
    expect(all.querySelector('caption')!.textContent).toBe('Comparisons at every size');
    expect(cells(all.querySelector('thead tr')!)).toEqual(['Cards', 'Sorted', 'Average of 200 shuffles', 'Adversary', 'Most possible']);
    expect([...all.querySelectorAll('tbody tr')].map(cells)).toEqual(SIZES.map((n) => TABLE[n]));
    // Clipped on screen, shown in print.
    expect(css).toMatch(/\.all-sizes-box \{\s*position: absolute;[^}]*clip: rect\(0 0 0 0\);/);
    expect(css.slice(css.indexOf('@media print'))).toMatch(/\.all-sizes-box \{\s*position: static;/);
  });

  it('the dot plot: one dot per card of the adversary\'s arrangement, place across and number up, with its description', () => {
    open();
    SIZES.forEach((n, i) => {
      setStop(i);
      const plot = main().querySelector<SVGSVGElement>('svg.dot-plot')!;
      const dots = [...plot.querySelectorAll('circle.dot')];
      expect(dots, String(n)).toHaveLength(n);
      const arrangement = runAdversary(n).arrangement;
      const cx = dots.map((d) => num(d.getAttribute('cx')));
      const cy = dots.map((d) => num(d.getAttribute('cy')));
      // Across: one place after another, evenly. Up: the number, so a larger number is drawn higher (smaller y).
      for (let p = 1; p < n; p++) expect(cx[p] - cx[p - 1]).toBeCloseTo(cx[1] - cx[0], 6);
      const scale = (cy[arrangement.indexOf(1)] - cy[arrangement.indexOf(n)]) / (n - 1);
      expect(scale, `${n}: the larger number is higher`).toBeGreaterThan(0);
      arrangement.forEach((v, p) => expect(cy[arrangement.indexOf(1)] - cy[p], `${n}: place ${p + 1}`).toBeCloseTo((v - 1) * scale, 6));
      expect(plot.getAttribute('role')).toBe('img');
      expect(plot.getAttribute('aria-label')).toContain(`${n === 1000 ? '1,000' : n} cards`);
      expect(plot.getAttribute('aria-describedby')).toBe('dot-description');
      const shown = main().querySelector('#dot-description')!.textContent!;
      expect(shown).toBe(dotDescription(n));
      // The sentence the page shows, read back into the arrangement it describes, is the adversary's (R4.1-1).
      expect(arrangementFromSentence(shown), `${n}: the sentence`).toEqual(arrangement);
    });
  });

  it('the description, its brackets filled from n, word for word at 20 and at 1,000', () => {
    expect(dotDescription(20)).toBe(
      'Place 1 holds 1, places 2 to 9 hold the even numbers 4 to 18, place 10 holds 2, places 11 to 18 hold 3 and the odd numbers to 17, and the last two places hold 20 and 19.',
    );
    expect(dotDescription(1000)).toBe(
      'Place 1 holds 1, places 2 to 499 hold the even numbers 4 to 998, place 500 holds 2, places 501 to 998 hold 3 and the odd numbers to 997, and the last two places hold 1,000 and 999.',
    );
  });

  it('works the numbers out once, then keeps them', () => {
    open();
    const first = scaleRows();
    history.replaceState(null, '', '#/');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    history.replaceState(null, '', '#/scale');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(scaleRows()).toBe(first);
    expect(first.map((r) => r.n)).toEqual([...SIZES]);
  });
});
