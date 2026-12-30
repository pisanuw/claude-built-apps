/**
 * The histogram in the reveal (AC-17, AC-18): where the player's first answer lands among every player's first
 * answer, as bars with their ranges and counts and as a text table, "Better than N% of players", the number of
 * answers, and a small chart of the moves; or one of its states: loading, not available (with "Try again"), the level
 * changed, and the notes for an answer that was not recorded. Only the words below are shown, never the server's.
 */
import { binsOf, rangeText, type Bin } from '../core/histogram';
import type { Histogram } from '../server/answers';
import { h } from './dom';

export const TEXT = {
  loading: "Loading other players' results",
  unavailable: "Other players' results are not available right now.",
  changed: 'This level has changed. Reload the page to get the new one.',
  busy: 'Your setting is not counted yet; it will be sent again.',
  full: 'This level has as many results as it can hold. Your setting still counts for you.',
  limit: 'This browser has sent too many settings for this level; this one is not counted.',
  first: 'You are the first to set this paragraph.',
  movesNote: "Moves are counted by each player's browser.",
  onlyFirst: 'Only your first answer counts in the histogram.',
} as const;

/** The class's histogram beside everyone's (AC-70): its own words. */
export const CLASS_TEXT = {
  title: 'Your class',
  loading: "Loading your class's results",
  unavailable: "Your class's results are not available right now.",
  changed: TEXT.changed,
  busy: 'Your setting is not counted in your class yet; it will be sent again.',
  full: 'Your class has as many results as it can hold. Your setting still counts for you.',
  limit: 'This browser has sent too many settings for this level in your class; this one is not counted.',
  first: 'You are the first in your class to set this paragraph.',
  gone: 'You are no longer in this class.',
  onlyFirst: 'Only your first answer in the class counts in its histogram.',
} as const;

export type Note = 'busy' | 'full' | 'limit';

/** Whose histogram: everyone's, or the class's (AC-70). */
export type Scope = 'players' | 'class';

export type HistogramView =
  | { readonly kind: 'gone' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'unavailable'; readonly retry: () => void }
  | { readonly kind: 'changed' }
  | {
      readonly kind: 'data';
      readonly histogram: Histogram;
      /** The score of the player's counted (first) answer, or null when it is not counted. */
      readonly you: number | null;
      readonly betterThan: number | null;
      readonly note: Note | null;
    };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Buckets for the moves chart: each distinct count when there are at most 8, else 8 equal ranges. */
export function moveBuckets(moves: readonly { moves: number; count: number }[], fmt: (n: number) => string = String): { label: string; count: number }[] {
  const list = [...moves].filter((m) => m.count > 0).sort((a, b) => a.moves - b.moves);
  if (list.length <= 8) return list.map((m) => ({ label: fmt(m.moves), count: m.count }));
  const lo = list[0].moves;
  const hi = list[list.length - 1].moves;
  const w = Math.ceil((hi - lo + 1) / 8);
  const out = Array.from({ length: 8 }, (_, i) => ({ from: lo + i * w, to: lo + (i + 1) * w - 1, count: 0 }));
  for (const m of list) out[Math.min(7, Math.floor((m.moves - lo) / w))].count += m.count;
  return out.filter((b) => b.from <= hi).map((b) => ({ label: b.from === b.to ? fmt(b.from) : `${fmt(b.from)} to ${fmt(b.to)}`, count: b.count }));
}

export function bars(rows: { label: string; count: number; you?: boolean }[], className: string): HTMLElement {
  const top = Math.max(1, ...rows.map((r) => r.count));
  return h('ol', { class: `bars ${className}`, 'aria-hidden': 'true' },
    ...rows.map((r) => {
      const bar = h('span', { class: 'bar' });
      bar.style.setProperty('--share', String(r.count / top));
      return h('li', { class: r.you ? 'you' : '' },
        h('span', { class: 'range' }, r.label),
        h('span', { class: 'track' }, bar),
        h('span', { class: 'count' }, String(r.count)),
        h('span', { class: 'you-label' }, r.you ? 'You' : ''),
      );
    }),
  );
}

function table(bins: readonly Bin[], youBin: number | null): HTMLElement {
  return h('table', { class: 'bins-table' },
    h('caption', {}, 'Totals of first answers'),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Total'), h('th', { scope: 'col' }, 'Answers'), h('th', { scope: 'col' }, 'Yours'))),
    h('tbody', {},
      ...bins.map((b) => h('tr', { class: b.index === youBin ? 'you' : '' },
        h('th', { scope: 'row' }, rangeText(b)),
        h('td', {}, String(b.count)),
        h('td', {}, b.index === youBin ? 'You' : ''),
      )),
    ),
  );
}

export function renderHistogram(view: HistogramView, scope: Scope = 'players'): HTMLElement {
  // The live region is the reveal's slot that holds this section and stays in the page (src/ui/level.ts), so each
  // new state is announced (R1b.1-5).
  const words = scope === 'class' ? CLASS_TEXT : TEXT;
  const id = scope === 'class' ? 'class-hist-title' : 'hist-title';
  const box = h('section', { class: `histogram${scope === 'class' ? ' class-histogram' : ''}`, 'aria-labelledby': id },
    h('h3', { id }, scope === 'class' ? CLASS_TEXT.title : 'Other players'));
  if (view.kind === 'gone') {
    box.append(h('p', { class: 'hist-state' }, CLASS_TEXT.gone));
    return box;
  }
  if (view.kind === 'loading') {
    box.append(h('p', { class: 'hist-state' }, words.loading));
    return box;
  }
  if (view.kind === 'unavailable') {
    const retry = h('button', { type: 'button', class: 'button small', 'aria-label': scope === 'class' ? "Try again: load your class's results" : "Try again: load other players' results" }, 'Try again');
    retry.addEventListener('click', () => view.retry());
    box.append(h('p', { class: 'hist-state' }, words.unavailable), retry);
    return box;
  }
  if (view.kind === 'changed') {
    box.append(h('p', { class: 'hist-state' }, words.changed));
    return box;
  }
  const hist = view.histogram;
  if (view.note) box.append(h('p', { class: `hist-note note-${view.note}` }, words[view.note]));
  if (hist.count < 2) {
    // "You are the first" only when the one counted answer is the player's own (R1b.1-1): with the player's answer not
    // counted, the count is said as it is.
    if (view.you !== null && hist.count === 1) box.append(h('p', { class: 'hist-state first' }, words.first));
    else box.append(h('p', { class: 'hist-facts' }, `${plural(hist.count, 'answer')} counted`));
    return box;
  }
  // The bins again from the scores, so the page never trusts a count it cannot add up (the same function as the server).
  const bins = binsOf(hist.optimum, hist.greedy, hist.scores);
  const youBin = view.you === null ? null : bins.find((b) => view.you !== null && view.you >= b.from && (b.to === null || view.you <= b.to))?.index ?? null;
  const facts = h('p', { class: 'hist-facts' });
  if (view.betterThan !== null) facts.append(h('strong', {}, `Better than ${view.betterThan}% of ${scope === 'class' ? 'your class' : 'players'}`), ' · ');
  facts.append(plural(hist.count, 'answer'), ' counted');
  box.append(facts);
  if (hist.omitted > 0) box.append(h('p', { class: 'hist-drawn' }, `Drawn from the ${hist.drawn.toLocaleString('en-US')} most common settings.`));
  box.append(
    h('figure', { class: 'hist-chart' },
      h('figcaption', {}, 'Totals of first answers, lowest (best) first'),
      bars(bins.map((b) => ({ label: rangeText(b), count: b.count, you: b.index === youBin })), 'score-bars'),
      h('ul', { class: 'sr-only' }, ...bins.map((b) => h('li', {}, `Total ${rangeText(b)}: ${plural(b.count, 'answer')}${b.index === youBin ? ', you' : ''}`))),
    ),
    h('details', { class: 'hist-table' }, h('summary', {}, 'The same numbers as a table'), table(bins, youBin)),
  );
  if (scope === 'class') return box;
  const buckets = moveBuckets(hist.moves);
  if (buckets.length) {
    box.append(
      h('figure', { class: 'moves-chart' },
        h('figcaption', {}, 'Moves to the first answer. ', TEXT.movesNote),
        bars(buckets, 'move-bars'),
        h('ul', { class: 'sr-only' }, ...buckets.map((b) => h('li', {}, `${b.label} moves: ${plural(b.count, 'player')}`))),
      ),
    );
  }
  return box;
}
