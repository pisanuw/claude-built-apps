/**
 * "Why does that work?" (AC-12): shown only once a pattern has climbed. It names both of B's coins, A's coin, draws
 * the three-part dial for the remainder of the chips divided by 3, and says the share sentence and the casino
 * sentences of SPEC section 3 whole. Until then nothing of B's rule is in the page.
 */
import { B_ALONE_BAD_SHARE } from '../core/drift';
import { P_A, P_B_BAD, P_B_GOOD } from '../core/rules';
import { formatPercent } from '../core/verdict';
import { el, svg } from './dom';

export const CASINO_SENTENCES = 'This needs a game whose odds depend on your chips. It is not a way to beat a casino.';

/** Section 3's share sentence, filled in. */
export function shareSentence(pattern: string, badShare: number): string {
  return `Game B used its bad coin on ${formatPercent(badShare)}% of its turns with ${pattern}, against ${formatPercent(B_ALONE_BAD_SHARE)}% when played alone.`;
}

const pct = (p: number) => `${formatPercent(p)}%`;

/** The dial: three parts for remainders 0, 1 and 2, the part for 0 marked as B's bad coin, the pointer on `at`. */
export function dial(at: 0 | 1 | 2): SVGSVGElement {
  const cx = 70;
  const cy = 70;
  const r = 60;
  const point = (deg: number, rad = r) => {
    const a = (deg * Math.PI) / 180;
    return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)].map((v) => v.toFixed(2)).join(' ');
  };
  const parts = ([0, 1, 2] as const).map((k) => {
    const mid = -90 + 120 * k;
    return svg(
      'g',
      { class: `dial-part ${k === 0 ? 'dial-bad' : 'dial-good'}`, 'data-remainder': k },
      svg('path', { d: `M ${cx} ${cy} L ${point(mid - 60)} A ${r} ${r} 0 0 1 ${point(mid + 60)} Z` }),
      svg('text', { x: point(mid, 40).split(' ')[0], y: (Number(point(mid, 40).split(' ')[1]) + 6).toFixed(2), 'text-anchor': 'middle', class: 'dial-digit' }, String(k)),
    );
  });
  const tip = point(-90 + 120 * at, 24);
  return svg(
    'svg',
    { viewBox: '0 0 140 140', width: 140, height: 140, class: 'dial', 'aria-hidden': 'true', focusable: 'false' },
    ...parts,
    svg('line', { x1: cx, y1: cy, x2: tip.split(' ')[0], y2: tip.split(' ')[1], class: 'dial-pointer' }),
    svg('circle', { cx, cy, r: 5, class: 'dial-hub' }),
  );
}

export interface Reveal {
  root: HTMLElement;
  /** The section's heading, which AC-54's button moves to and focuses. */
  heading: HTMLElement;
  /** Shows the section with the share sentence about `pattern`. */
  show(pattern: string, badShare: number): void;
}

export function createReveal(): Reveal {
  const share = el('p', { class: 'share' });
  const heading = el('h2', { id: 'why-heading', tabindex: -1 }, 'Why does that work?');
  const root = el(
    'section',
    { class: 'reveal', 'aria-labelledby': 'why-heading', hidden: true },
    heading,
    el('p', {}, `Game A is one coin that wins ${pct(P_A)} of the time.`),
    el(
      'p',
      {},
      `Game B has two coins. When your chips are a multiple of 3, it tosses a bad coin that wins ${pct(P_B_BAD)} of the time. Otherwise it tosses a good coin that wins ${pct(P_B_GOOD)} of the time.`,
    ),
    el(
      'div',
      { class: 'dial-row' },
      dial(1),
      el(
        'div',
        {},
        el('p', { class: 'dial-caption' }, 'The dial shows the remainder when your chips are divided by 3. At 100 chips it points to 1.'),
        el(
          'ul',
          { class: 'dial-key' },
          el('li', {}, `0, a multiple of 3: game B tosses its bad coin (${pct(P_B_BAD)}).`),
          el('li', {}, `1: game B tosses its good coin (${pct(P_B_GOOD)}).`),
          el('li', {}, `2: game B tosses its good coin (${pct(P_B_GOOD)}).`),
        ),
      ),
    ),
    el(
      'p',
      {},
      'Played alone, game B lands on a multiple of 3 more than a third of the time, so its bad coin costs more than its good coin earns. Turns of game A in between shift the chips so that game B meets its bad coin less often, and then its good coin wins more than game A loses.',
    ),
    share,
    el('p', { class: 'casino' }, CASINO_SENTENCES),
  );
  return {
    root,
    heading,
    show(pattern, badShare) {
      share.textContent = shareSentence(pattern, badShare);
      root.hidden = false;
    },
  };
}
