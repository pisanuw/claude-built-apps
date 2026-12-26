/**
 * "Why does that work?" (AC-12): shown only once a pattern has climbed. It names both of B's coins, A's coin, draws
 * the three-part dial for the remainder of the chips divided by 3, and says the share sentence and the casino
 * sentences of SPEC section 3 whole. Until then nothing of B's rule is in the page.
 */
import { B_ALONE_BAD_SHARE, exact, SEEING_PLAYER } from '../core/drift';
import { mod3, P_A, P_B_BAD, P_B_GOOD, START_CHIPS, toss, type Game, type RandomSource, type Toss } from '../core/rules';
import { formatDrift, formatPercent } from '../core/verdict';
import { el, svg } from './dom';

export const CASINO_SENTENCES = 'This needs a game whose odds depend on your chips. It is not a way to beat a casino.';
/** Section 3's third fixed words: a fixed pattern against a player who looks first (AC-14). */
export const LOOKS_FIRST = 'A fixed pattern is a plan made in advance: it never looks at your chips. A player who can see the dial looks first and then chooses, and does far better.';
export const SEEING_DRIFT = formatDrift(exact(SEEING_PLAYER).drift);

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
  /** Shows the section with the share sentence about `pattern`, which the step-by-step player then follows (S2-5). */
  show(pattern: string, badShare: number): void;
  /** Says the seeing player's run is on the chart, with its average after the last turn (AC-14). */
  seeingShown(average: number | null): void;
}

export interface RevealOptions {
  /** The step-by-step player's coin (a test passes a fake). */
  random?: RandomSource;
  /** "Run that player" pressed: `on` says whether its line should now be on the chart. */
  onSeeing?: (on: boolean) => void;
}

/** The words for the coin a toss used. */
function coinWords(t: Toss): string {
  if (t.coin === 'A') return `game A's coin (wins ${formatPercent(t.probability)}%)`;
  return t.coin === 'B-bad' ? `game B's bad coin (wins ${formatPercent(t.probability)}%)` : `game B's good coin (wins ${formatPercent(t.probability)}%)`;
}

export function createReveal(options: RevealOptions = {}): Reveal {
  const random = options.random ?? Math.random;
  const share = el('p', { class: 'share' });
  const dialSlot = el('div', { class: 'dial-slot' }, dial(1));
  const dialCaption = el('p', { class: 'dial-caption' });

  // ---- The step-by-step player (AC-13, AC-15) ----
  const following = el('p', { class: 'following' });
  const stepStatus = el('div', { class: 'step-status', role: 'status' });
  const counts = el('p', { class: 'step-counts' });
  const nextTurn = el('button', { type: 'button', class: 'primary' }, 'Next turn');
  const tossA = el('button', { type: 'button', class: 'secondary' }, 'Toss A');
  const tossB = el('button', { type: 'button', class: 'secondary' }, 'Toss B');
  const ten = el('button', { type: 'button', class: 'secondary' }, 'Play 10 turns');
  const again = el('button', { type: 'button', class: 'secondary' }, 'Start again');
  const step = el(
    'div',
    { class: 'step', role: 'group', 'aria-labelledby': 'step-heading' },
    el('h3', { id: 'step-heading' }, 'Toss it yourself'),
    el('p', {}, 'Start at 100 chips and watch the dial. "Next turn" plays the next letter of the pattern; "Toss A" and "Toss B" let you choose.'),
    following,
    el('div', { class: 'step-buttons' }, nextTurn, tossA, tossB, ten, again),
    stepStatus,
    counts,
  );
  let pattern = '';
  let chips = START_CHIPS;
  let place = 0;
  let turns = 0;
  let bTosses = 0;
  let badTosses = 0;

  const drawDial = () => {
    const r = mod3(chips);
    dialSlot.replaceChildren(dial(r));
    dialCaption.textContent = `The dial shows the remainder when your chips are divided by 3. At ${chips} chips it points to ${r}.`;
  };
  const drawCounts = () => {
    counts.textContent = `Turns tossed by hand: ${turns}. Chips: ${chips}. Game B's tosses on its bad coin: ${badTosses} of ${bTosses}.`;
  };
  const play = (game: Game): string => {
    const t = toss(game, chips, random);
    chips = t.chips;
    turns++;
    if (game === 'B') {
      bTosses++;
      if (t.coin === 'B-bad') badTosses++;
    }
    return `Turn ${turns}: ${coinWords(t)}. ${t.win ? 'Win' : 'Lose'}. Chips: ${chips}. Dial: ${mod3(chips)}.`;
  };
  const patternTurn = () => {
    const game = pattern[place] as Game;
    place = (place + 1) % pattern.length;
    return play(game);
  };
  const say = (...lines: string[]) => {
    stepStatus.replaceChildren(...lines.map((l) => el('p', {}, l)));
    drawDial();
    drawCounts();
  };
  nextTurn.addEventListener('click', () => say(patternTurn()));
  tossA.addEventListener('click', () => say(play('A')));
  tossB.addEventListener('click', () => say(play('B')));
  ten.addEventListener('click', () => {
    const before = chips;
    let last = '';
    for (let i = 0; i < 10; i++) last = patternTurn();
    const change = chips - before;
    say(`10 turns of ${pattern}: ${change >= 0 ? '+' : ''}${change} chips.`, last);
  });
  const reset = () => {
    chips = START_CHIPS;
    place = 0;
    turns = 0;
    bTosses = 0;
    badTosses = 0;
  };
  again.addEventListener('click', () => {
    reset();
    say(`Back to ${START_CHIPS} chips. Dial: ${mod3(START_CHIPS)}.`);
  });

  // ---- The player who sees the dial (AC-14) ----
  const runSeeing = el('button', { type: 'button', class: 'secondary', 'aria-pressed': 'false' }, 'Run that player');
  const seeingStatus = el('p', { class: 'seeing-status', role: 'status' });
  runSeeing.addEventListener('click', () => {
    const on = runSeeing.getAttribute('aria-pressed') !== 'true';
    runSeeing.setAttribute('aria-pressed', String(on));
    options.onSeeing?.(on);
  });
  const seeing = el(
    'div',
    { class: 'seeing' },
    el('h3', {}, 'A player who can see the dial'),
    el('p', {}, 'This player looks at the dial before every toss and chooses the game. Its rule: A on a multiple of 3, B otherwise.'),
    el('p', {}, `Exact drift: ${SEEING_DRIFT} chips per 1,000 turns.`),
    el('p', { class: 'looks-first' }, LOOKS_FIRST),
    runSeeing,
    seeingStatus,
  );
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
      dialSlot,
      el(
        'div',
        {},
        dialCaption,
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
    step,
    seeing,
  );
  drawDial();
  drawCounts();
  return {
    root,
    heading,
    show(p, badShare) {
      share.textContent = shareSentence(p, badShare);
      if (p !== pattern) {
        // A new pattern to follow starts from its first letter; the chips and counts stay.
        pattern = p;
        place = 0;
        following.textContent = `"Next turn" follows ${p}.`;
      }
      root.hidden = false;
    },
    seeingShown(average) {
      seeingStatus.textContent =
        average === null ? '' : `Average of 1,000 players who see the dial, after 1,000 turns: ${Math.round(average)} chips. Its line is on the chart above.`;
    },
  };
}
