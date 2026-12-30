/**
 * World 4's histogram (AC-67): the total demerits of each player's best result (the best of their 3 newest
 * submissions), binned as AC-16 with the ten optima and the ten greedy totals summed; the player's place, ordered by
 * demerits and then steps; and, among optimal totals, the steps. Only these words are shown, never the server's.
 */
import { binsOf, rangeTextWith } from '../core/histogram';
import type { SetHistogram } from '../server/sets';
import { placeAmong, withOptimal } from '../server/sets';
import { bars, moveBuckets } from './histogram';
import { h } from './dom';

export const SET_TEXT = {
  stepsNote: "Steps are counted by each player's browser.",
  first: 'You are the first to submit a result for World 4.',
  busy: 'Your setting is not counted yet; it will be sent again.',
  full: 'World 4 has as many results as it can hold. Your result still counts for you.',
  limit: 'World 4 has counted 20 of your results; this one is not counted.',
  same: 'These ten settings are already counted for this browser, with the steps first sent; this run’s steps are not counted.',
} as const;

/** The class's World 4 histogram beside everyone's (AC-70): its own words. */
export const CLASS_SET_TEXT = {
  title: 'Your class',
  first: 'You are the first in your class to submit a result for World 4.',
  busy: 'Your result is not counted in your class yet; Submit sends it again.',
  full: 'Your class has as many results as it can hold. Your result still counts for you.',
  limit: 'Your class has counted 20 of your results; this one is not counted.',
  same: 'These ten settings are already counted in your class, with the steps first sent; this run’s steps are not counted there.',
} as const;

export type SetNote = 'busy' | 'full' | 'limit' | 'same';

const num = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "Drawn from the newest N results." when the set key's read left results out. */
export const drawnText = (n: number) => `Drawn from the newest ${num(n)} results.`;

/**
 * `you`: the player's counted result (the one just recorded, or the device's recorded best), or null when it is not
 * counted (`busy`, `full`, `limit`).
 */
export function renderSetHistogram(hist: SetHistogram, you: { total: number; steps: number } | null, note: SetNote | null, scope: 'players' | 'class' = 'players'): HTMLElement {
  const words = scope === 'class' ? CLASS_SET_TEXT : SET_TEXT;
  const id = scope === 'class' ? 'class-set-hist-title' : 'set-hist-title';
  const box = h('section', { class: `histogram set-histogram${scope === 'class' ? ' class-histogram' : ''}`, 'aria-labelledby': id }, h('h3', { id }, scope === 'class' ? CLASS_SET_TEXT.title : 'Other players'));
  if (note) box.append(h('p', { class: `hist-note note-${note}` }, words[note]));
  if (hist.omitted > 0) box.append(h('p', { class: 'hist-drawn' }, drawnText(hist.drawn)));
  // The player's own result is counted even when an older copy of the read lacks it.
  // The optimal bests come from `optimalSteps`, the others from `results` (R7.1-2).
  const sent = withOptimal(hist);
  const counted = you !== null && sent.some((r) => r.total === you.total && r.steps === you.steps);
  const results = you !== null && !counted ? [...sent, { ...you, count: 1 }] : sent;
  const scores = you !== null && !counted ? [...hist.scores.filter((s) => s.score !== you.total), { score: you.total, count: (hist.scores.find((s) => s.score === you.total)?.count ?? 0) + 1 }] : hist.scores;
  // Counted from the totals: the answer's `results` hold only the bests at this result's total below the optimum.
  const count = scores.reduce((s, r) => s + r.count, 0);
  if (count < 2) {
    box.append(h('p', { class: 'hist-state first' }, you !== null && count === 1 ? words.first : `${plural(count, 'result')} counted`));
    box.append(h('p', { class: 'small steps-note' }, SET_TEXT.stepsNote));
    return box;
  }
  const bins = binsOf(hist.optimum, hist.greedy, scores);
  const youBin = you === null ? null : (bins.find((b) => you.total >= b.from && (b.to === null || you.total <= b.to))?.index ?? null);
  const facts = h('p', { class: 'hist-facts' });
  if (you !== null) {
    const higher = scores.reduce((s, x) => s + (x.score > you.total ? x.count : 0), 0);
    facts.append(
      h('strong', {}, `Your place: ${num(placeAmong(you, scores, results))} of ${num(count)}`),
      ' (by total demerits, then steps) · ',
      h('strong', {}, `Better than ${Math.floor((100 * higher) / count)}% of ${scope === 'class' ? 'your class' : 'players'}`),
      ' · ',
    );
  }
  facts.append(plural(count, 'player'), ' counted');
  box.append(
    facts,
    h('figure', { class: 'hist-chart' },
      h('figcaption', {}, 'Total demerits of each player’s best result, lowest (best) first'),
      bars(bins.map((b) => ({ label: rangeTextWith(b, num), count: b.count, you: b.index === youBin })), 'score-bars'),
      h('ul', { class: 'sr-only' }, ...bins.map((b) => h('li', {}, `Total ${rangeTextWith(b, num)}: ${plural(b.count, 'player')}${b.index === youBin ? ', you' : ''}`))),
    ),
    h('details', { class: 'hist-table' },
      h('summary', {}, 'The same numbers as a table'),
      h('table', { class: 'bins-table' },
        h('caption', {}, 'Total demerits of each player’s best result'),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Total'), h('th', { scope: 'col' }, 'Players'), h('th', { scope: 'col' }, 'Yours'))),
        h('tbody', {}, ...bins.map((b) => h('tr', { class: b.index === youBin ? 'you' : '' }, h('th', { scope: 'row' }, rangeTextWith(b, num)), h('td', {}, num(b.count)), h('td', {}, b.index === youBin ? 'You' : '')))),
      ),
    ),
  );
  const steps = results.filter((r) => r.total === hist.optimum).map((r) => ({ moves: r.steps, count: r.count }));
  if (steps.length) {
    const buckets = moveBuckets(steps, num);
    box.append(
      h('figure', { class: 'moves-chart' },
        h('figcaption', {}, 'Steps of the optimal results, fewest first.'),
        bars(buckets, 'move-bars'),
        h('ul', { class: 'sr-only' }, ...buckets.map((b) => h('li', {}, `${b.label} steps: ${plural(b.count, 'player')}`))),
      ),
    );
  }
  box.append(h('p', { class: 'small steps-note' }, SET_TEXT.stepsNote));
  return box;
}
