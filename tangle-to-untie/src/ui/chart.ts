/**
 * The crossing chart (AC-17): one point per position, a dashed line at 11 labelled "start", the highest point
 * labelled, and the same numbers as text for screen readers.
 */
export const START_COUNT = 11;
const W = 320;
const H = 150;
const LEFT = 26;
const RIGHT = 300;
const TOP = 16;
const BOTTOM = 128;
const MAX = 14;

const xAt = (i: number, last: number) => LEFT + ((RIGHT - LEFT) * i) / Math.max(last, 1);
const yAt = (n: number) => BOTTOM - ((BOTTOM - TOP) * n) / MAX;

export function chartSvg(counts: readonly number[]): string {
  const last = Math.max(counts.length - 1, 18);
  const pts = counts.map((n, i) => [xAt(i, last), yAt(n)] as const);
  const peak = Math.max(...counts);
  const peakAt = counts.indexOf(peak);
  const [px, py] = pts[peakAt];
  const anchor = px > RIGHT - 40 ? 'end' : px < LEFT + 30 ? 'start' : 'middle';
  const parts = [
    `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">`,
    `<line class="chart-axis" x1="${LEFT}" y1="${BOTTOM}" x2="${RIGHT}" y2="${BOTTOM}"/>`,
    `<line class="chart-axis" x1="${LEFT}" y1="${TOP}" x2="${LEFT}" y2="${BOTTOM}"/>`,
    `<text class="chart-label" x="${LEFT - 6}" y="${BOTTOM + 4}" text-anchor="end">0</text>`,
    `<text class="chart-label" x="${LEFT - 6}" y="${yAt(MAX) + 4}" text-anchor="end">${MAX}</text>`,
    `<line class="chart-start" x1="${LEFT}" y1="${yAt(START_COUNT)}" x2="${RIGHT}" y2="${yAt(START_COUNT)}"/>`,
    `<text class="chart-label chart-start-label" x="${RIGHT}" y="${yAt(START_COUNT) + 13}" text-anchor="end">start</text>`,
    `<polyline class="chart-line" points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>`,
    ...pts.map(([x, y], i) => `<circle class="chart-point" data-value="${counts[i]}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"/>`),
    `<text class="chart-label chart-peak" data-peak="${peak}" x="${px.toFixed(1)}" y="${(py - 7).toFixed(1)}" text-anchor="${anchor}">peak ${peak}</text>`,
    `<text class="chart-label" x="${(LEFT + RIGHT) / 2}" y="${H - 4}" text-anchor="middle">moves</text>`,
    `</svg>`,
  ];
  return parts.join('');
}

export function chartText(counts: readonly number[]): string {
  const moves = counts.length - 1;
  return `Crossings after each move, from the start (${moves} ${moves === 1 ? 'move' : 'moves'}): ${counts.join(', ')}. Highest: ${Math.max(...counts)}.`;
}
