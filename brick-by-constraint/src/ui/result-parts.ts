/**
 * Pieces of a result that the workspace and the shared page (AC-60) both show: the summary card's verdict, numbers
 * and "What this checks" (AC-44), the flagged bricks with their legend (AC-36), and the parts table (AC-9). Every
 * text goes in with `textContent` (AC-61).
 */
import { formatCount } from '../core/model';
import type { PartRow } from '../core/parts';
import { partsTotal } from '../core/parts';
import { PALETTE } from '../core/palette';
import type { Check, FlaggedBrick } from '../core/stability';
import { el } from './dom';
import { CHECK, flagText } from './states';

/** The summary card's content: the verdict in words, the six numbers and the disclosure. */
export function summaryContent(check: Check, bricks: number): HTMLElement[] {
  // Each term and its number in one box, so a number never wraps away from its word (m5b's observation 7).
  const row = (term: string, value: number) => [el('div', { class: 'number' }, el('dt', { text: term }), el('dd', { text: formatCount(value) }))];
  const numbers = el(
    'dl',
    { class: 'numbers' },
    ...row('Bricks', bricks),
    ...row('Pieces', check.pieces),
    ...row('Floating', check.floating.length),
    ...row('Hung', check.hung.length),
    ...row('Weak joins', check.weak.length),
    ...row('Stacked seams', check.alignedSeams),
  );
  const details = el('details', { class: 'what-this-checks' }, el('summary', { text: CHECK.disclosureTitle }), el('p', { text: CHECK.disclosure }));
  return [el('p', { class: 'verdict' }, el('strong', { text: check.verdict })), numbers, details];
}

/** "Flagged bricks": the legend and the list; with `onShow`, each flag has a "Show" button. */
export function flagsContent(check: Check, onShow?: (f: FlaggedBrick) => void): HTMLElement[] {
  const legend = el(
    'ul',
    { class: 'flag-legend', 'aria-label': 'What the marks mean' },
    el('li', {}, el('span', { class: 'legend-icon legend-floating', 'aria-hidden': 'true' }), 'Floating: a red hatch'),
    el('li', {}, el('span', { class: 'legend-icon legend-hung', 'aria-hidden': 'true' }), 'Hung: a dashed outline'),
    el('li', {}, el('span', { class: 'legend-icon legend-weak', 'aria-hidden': 'true' }), 'Weak join: a dot'),
  );
  const all: { label: 'Floating' | 'Hung' | 'Weak join'; f: FlaggedBrick }[] = [
    ...check.floating.map((f) => ({ label: 'Floating' as const, f })),
    ...check.hung.map((f) => ({ label: 'Hung' as const, f })),
    ...check.weak.map((f) => ({ label: 'Weak join' as const, f })),
  ];
  let list: HTMLElement;
  if (all.length === 0) list = el('p', { class: 'flag-none', text: CHECK.nothingFlagged });
  else {
    list = el('ul', { class: 'flag-list' });
    all.forEach(({ label, f }, k) => {
      const id = `flag-${k}`;
      const item = el('li', {}, el('span', { id, text: flagText(label, f) }));
      if (onShow) {
        const show = el('button', { type: 'button', class: 'flag-show', text: CHECK.show, 'aria-describedby': id });
        show.addEventListener('click', () => onShow(f));
        item.append(show);
      }
      list.append(item);
    });
  }
  return [el('h3', { text: 'Flagged bricks' }), legend, list];
}

/** The parts table (AC-9). */
export function partsTable(rows: readonly PartRow[]): HTMLTableElement {
  return el(
    'table',
    { class: 'parts' },
    el('caption', { class: 'visually-hidden', text: 'Parts list' }),
    el('thead', {}, el('tr', {}, ...['Part', 'Description', 'Colour', 'Colour code', 'Count'].map((h) => el('th', { scope: 'col', text: h })))),
    el(
      'tbody',
      {},
      ...rows.map((r) => {
        const swatch = el('span', { class: 'swatch', 'aria-hidden': 'true' });
        swatch.style.background = PALETTE.find((p) => p.code === r.colourCode)?.hex ?? 'transparent';
        return el('tr', {}, el('td', { text: r.part }), el('td', { text: r.description }), el('td', {}, swatch, r.colour), el('td', { class: 'num', text: r.colourCode }), el('td', { class: 'num', text: formatCount(r.count) }));
      }),
    ),
    el('tfoot', {}, el('tr', {}, el('th', { scope: 'row', colspan: 4, text: 'Total' }), el('td', { class: 'num', text: formatCount(partsTotal(rows)) }))),
  );
}
