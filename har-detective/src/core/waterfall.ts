/**
 * Waterfall renderer: builds the SVG timeline as a string so it can be unit
 * tested; the UI layer just injects it into the page. Each row is one request
 * with its phases (dns, connect, ssl, send, wait, receive) drawn as stacked
 * colored segments plus a type tag, a label and a hover tooltip. Colours come from the
 * page's stylesheet (the wf-, p- and t- classes), so the waterfall follows the
 * light and dark theme.
 */

import type { Entry, ResourceType } from './types';
import { formatBytes, formatMs, shortPath } from './format';

/** The phases the waterfall draws, in spec order (ssl overlaps connect and is drawn inside it). */
export const PHASES = ['blocked', 'dns', 'connect', 'send', 'wait', 'receive'] as const;

/** The class that colours a phase's segment or swatch. */
export const phaseClass = (phase: string): string => `p-${phase}`;

/** The class that colours a resource type's dot or swatch. */
export const typeClass = (type: ResourceType): string => `t-${type}`;

/** The type in a few letters, so a row does not say it by its dot's colour alone. */
const TYPE_TAG: Record<ResourceType, string> = {
  document: 'doc',
  script: 'js',
  stylesheet: 'css',
  image: 'img',
  font: 'font',
  xhr: 'xhr',
  media: 'media',
  other: 'other',
};

export interface WaterfallOptions {
  width?: number;
  rowHeight?: number;
  /** Width of the names' column; 0 leaves the names out (the small preview). */
  labelWidth?: number;
  /** Longest name drawn, in characters. */
  labelChars?: number;
  maxRows?: number;
  /** Only draw these types; undefined draws everything. */
  types?: Set<ResourceType>;
  /** Row indexes (entry.index) to visually highlight, e.g. a finding's entries. */
  highlight?: Set<number>;
}

const LABEL_WIDTH = 264;
/** Where a name starts, after its dot and type tag. */
const NAME_X = 58;
/** The time axis above the first row. */
export const AXIS_HEIGHT = 22;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Pick a round tick step so the axis shows at most 8 gridlines, however long the session. */
export function tickStep(totalMs: number): number {
  const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 30000, 60000];
  for (const s of steps) {
    if (totalMs / s <= 8) return s;
  }
  // One entry with a wrong clock can make a session years long: the step grows with it.
  let step = 120000;
  while (totalMs / step > 8) step *= 2;
  return step;
}

export function waterfallSvg(entries: Entry[], opts: WaterfallOptions = {}): string {
  const width = opts.width ?? 960;
  const rowHeight = opts.rowHeight ?? 20;
  const maxRows = opts.maxRows ?? 400;
  const labelWidth = opts.labelWidth ?? LABEL_WIDTH;
  const plotX = labelWidth || 8;
  // Small rows keep a readable bar; tall ones keep air between bars.
  const barInset = rowHeight < 16 ? 2 : rowHeight < 24 ? 4 : 6;
  const barHeight = rowHeight - 2 * barInset;

  const visible = entries
    .filter((e) => !opts.types || opts.types.has(e.type))
    .slice(0, maxRows);
  const totalMs = Math.max(1, ...visible.map((e) => e.start + e.time));
  const chartWidth = width - plotX - 10;
  const x = (ms: number) => plotX + (ms / totalMs) * chartWidth;
  const height = AXIS_HEIGHT + visible.length * rowHeight + 6;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
      `width="${width}" height="${height}" font-family="system-ui, sans-serif" font-size="11">`,
  );

  // Time axis with gridlines.
  const step = tickStep(totalMs);
  // On a narrow drawing every second (or third) line has its time, so that two times never touch.
  const room = Math.ceil(((formatMs(totalMs).length + 2) * 7.2) / ((step / totalMs) * chartWidth));
  for (let t = 0; t <= totalMs; t += step) {
    const px = x(t);
    parts.push(`<line x1="${px.toFixed(1)}" y1="${AXIS_HEIGHT}" x2="${px.toFixed(1)}" y2="${height}" class="wf-grid" stroke-width="1"/>`);
    // Without the names' column the first time would be cut at the left edge.
    const anchor = px < 20 ? 'start' : px > width - 20 ? 'end' : 'middle';
    if (Math.round(t / step) % room === 0) parts.push(`<text x="${px.toFixed(1)}" y="14" class="wf-tick" text-anchor="${anchor}">${formatMs(t)}</text>`);
  }

  visible.forEach((e, row) => {
    const y = AXIS_HEIGHT + row * rowHeight;
    const mid = y + rowHeight / 2 + 4;
    const highlighted = opts.highlight?.has(e.index) ?? false;
    if (highlighted) {
      // The group gives what is drawn on the marker its own colours: the marker is bright in both themes.
      parts.push(`<g class="wf-marked"><rect x="0" y="${y}" width="${width}" height="${rowHeight}" class="wf-hl"/>`);
    } else if (row % 2 === 1 && labelWidth > 0) {
      parts.push(`<rect x="0" y="${y}" width="${width}" height="${rowHeight}" class="wf-alt"/>`);
    }

    if (labelWidth > 0) {
      const failed = e.status >= 400 || e.status === 0;
      // A failed request says so in words too, not only in red.
      const label =
        `${e.method === 'GET' ? '' : `${e.method} `}${shortPath(e.path, opts.labelChars ?? 30)}` +
        (failed ? ` ${e.status || 'no response'}` : '');
      parts.push(
        `<circle cx="10" cy="${(y + rowHeight / 2).toFixed(1)}" r="3.5" class="${typeClass(e.type)}"/>`,
        `<text x="20" y="${mid.toFixed(1)}" class="wf-type">${TYPE_TAG[e.type]}</text>`,
        `<text x="${NAME_X}" y="${mid.toFixed(1)}" class="${failed ? 'wf-label failed' : 'wf-label'}">${esc(label)}</text>`,
      );
    }

    // Phase segments in spec order, skipping zero-length phases.
    let cursor = e.start;
    const segs: string[] = [];
    // ssl overlaps connect in the HAR spec, so it is drawn inside connect's slot (PHASES leaves it out).
    for (const phase of PHASES) {
      const dur = e.phases[phase];
      if (dur <= 0) continue;
      const x0 = x(cursor);
      const w = Math.max(1, x(cursor + dur) - x0);
      segs.push(
        `<rect x="${x0.toFixed(1)}" y="${(y + barInset).toFixed(1)}" width="${w.toFixed(1)}" ` +
          `height="${barHeight}" class="${phaseClass(phase)}" rx="1"/>`,
      );
      cursor += dur;
    }
    if (segs.length === 0) {
      // Cached or zero-timing entries still get a sliver so the row is visible.
      segs.push(
        `<rect x="${x(e.start).toFixed(1)}" y="${(y + barInset).toFixed(1)}" width="2" height="${barHeight}" class="p-cached"/>`,
      );
    }
    const tooltip =
      `${e.method} ${e.url}\n${e.status || 'no response'} · ${formatBytes(e.transferSize)} · ` +
      `${formatMs(e.time)}\nstart ${formatMs(e.start)} · wait ${formatMs(e.phases.wait)} · ` +
      `receive ${formatMs(e.phases.receive)}`;
    parts.push(`<g><title>${esc(tooltip)}</title>${segs.join('')}</g>${highlighted ? '</g>' : ''}`);
  });

  parts.push('</svg>');
  return parts.join('');
}

/** How many entries were omitted by the row cap, for the UI to disclose. */
export function omittedRows(entries: Entry[], opts: WaterfallOptions = {}): number {
  const filtered = entries.filter((e) => !opts.types || opts.types.has(e.type));
  return Math.max(0, filtered.length - (opts.maxRows ?? 400));
}

/** The strip's own units across: it stretches to its column, so they are shares of the session, not pixels. */
const STRIP_WIDTH = 1000;
/** Up to this many requests, a strip has one tick for each. */
const STRIP_TICKS = 250;

/**
 * When in the session a finding's requests ran: a marker stroke over the time
 * they span and a tick for each one. Every strip in a report shares one scale
 * (the whole session), so the strips of a list read as one chart. With `marked`
 * off it is the session itself, with nothing marked on it (a clean report).
 */
export function evidenceStrip(entries: Entry[], totalMs: number, marked = true): string {
  const total = Math.max(1, totalMs);
  const at = (ms: number): number => Math.min(STRIP_WIDTH, (ms / total) * STRIP_WIDTH);
  const all = entries.map((e) => {
    const w = Math.max(10, at(e.start + e.time) - at(e.start));
    return { x: Math.min(at(e.start), STRIP_WIDTH - w), w };
  });
  // Thousands of requests share a few hundred places: one tick, the longest, for each.
  const places = new Map<number, { x: number; w: number }>();
  for (const t of all) {
    const key = all.length > STRIP_TICKS ? Math.round(t.x / 4) : places.size;
    if ((places.get(key)?.w ?? 0) < t.w) places.set(key, t);
  }
  const ticks = [...places.values()];
  const from = Math.max(0, Math.min(...ticks.map((t) => t.x)) - 12);
  const to = Math.min(STRIP_WIDTH, Math.max(...ticks.map((t) => t.x + t.w)) + 12);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${STRIP_WIDTH} 20" preserveAspectRatio="none" ` +
    `class="strip" aria-hidden="true" focusable="false">` +
    `<rect x="0" y="9.5" width="${STRIP_WIDTH}" height="1" class="strip-line"/>` +
    (marked ? `<rect x="${from.toFixed(1)}" y="0" width="${(to - from).toFixed(1)}" height="20" class="wf-hl"/>` : '') +
    ticks.map((t) => `<rect x="${t.x.toFixed(1)}" y="5" width="${t.w.toFixed(1)}" height="10" class="strip-tick"/>`).join('') +
    `</svg>`
  );
}
