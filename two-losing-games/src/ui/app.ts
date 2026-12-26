/**
 * The home screen of milestone 1 (SPEC section 5): the goal sentence, "Play game A" and "Play game B", the result
 * and the chart, the pattern box, "Now mix them. Try ABB." and, after a climb, "Why does that work?".
 *
 * Layout (AC-6, AC-7, AC-11, S2-2): the result, the nudge and the chart sit right under the two game buttons, so a
 * press of either leaves the buttons, the verdict and the whole chart in one screen at 375 x 667. After every run the
 * block is scrolled into view with `block: 'nearest'` and no smooth behaviour: from the game buttons nothing moves,
 * and from the pattern box below the chart the block's top comes to the top of the screen, at once.
 */
import { exactForPattern } from '../core/drift';
import { checkPattern, isMixed, onlyGame } from '../core/pattern';
import { DEFAULT_SEED } from '../core/rules';
import { finalAverage, simulate, type Run } from '../core/run';
import { formatDrift, LUCK_SENTENCE, luckHides, verdictOf, type Verdict } from '../core/verdict';
import { createChart } from './chart';
import { el } from './dom';
import { createReveal, type Reveal } from './reveal';

export const GOAL_SENTENCE = 'Two games. Each one loses chips. Mix them so your chips climb.';
export const NO_MONEY = 'Play chips only. No money.';
export const NUDGE = 'Now mix them. Try ABB.';

export interface Result {
  pattern: string;
  seed: number;
  run: Run;
  drift: number;
  badShare: number | null;
  verdict: Verdict;
  /** The run's average after 1,000 turns, rounded to a whole number as shown. */
  averageShown: number;
}

export interface AppOptions {
  /** Lets the page paint "Running..." before the run's work; a test may replace it. */
  yieldToPaint?: () => Promise<void>;
  /** Computes a run (a test may make it smaller). */
  simulate?: (pattern: string, seed: number) => Run;
}

export interface App {
  /** Runs a pattern as the buttons do; resolves once the result is shown. */
  run(pattern: string): Promise<void>;
  results: ReadonlyMap<string, Result>;
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function mountApp(root: HTMLElement, options: AppOptions = {}): App {
  const yieldToPaint = options.yieldToPaint ?? defaultYield;
  const sim = options.simulate ?? ((p: string, s: number) => simulate(p, s));
  let main = root.querySelector('main');
  if (!main) {
    main = el('main', { id: 'main' });
    root.append(main);
  }

  // ---- The first screen ----
  const playA = el('button', { type: 'button', class: 'primary' }, 'Play game A');
  const playB = el('button', { type: 'button', class: 'primary' }, 'Play game B');
  const games = el(
    'div',
    { class: 'games' },
    el('div', { class: 'game' }, playA, el('p', { class: 'game-note' }, 'One coin that wins 49.5% of the time.')),
    el('div', { class: 'game' }, playB, el('p', { class: 'game-note' }, 'Has a secret.')),
  );

  // ---- The result, the nudge and the chart ----
  const result = el('div', { class: 'result', role: 'status', 'aria-live': 'polite' });
  const nudgeButton = el('button', { type: 'button', class: 'primary' }, 'Run ABB');
  const nudge = el('div', { class: 'nudge', hidden: true }, el('p', {}, NUDGE), nudgeButton);
  const chart = createChart();
  chart.root.hidden = true;
  const outcome = el('section', { class: 'outcome', 'aria-label': 'Result', tabindex: -1 }, result, nudge, chart.root);

  // ---- The pattern box ----
  const input = el('input', {
    id: 'pattern',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    'aria-describedby': 'pattern-help pattern-message',
  });
  const message = el('p', { id: 'pattern-message', class: 'message', role: 'alert' });
  const key = (label: string) => el('button', { type: 'button', class: 'key' }, label);
  const keyA = key('A');
  const keyB = key('B');
  const del = el('button', { type: 'button', class: 'key secondary' }, 'Delete');
  const clear = el('button', { type: 'button', class: 'key secondary' }, 'Clear');
  const runButton = el('button', { type: 'submit', class: 'primary' }, 'Run');
  const form = el(
    'form',
    { class: 'pattern-form', novalidate: true },
    el('label', { for: 'pattern' }, 'Your pattern'),
    el('p', { id: 'pattern-help', class: 'help' }, 'Up to 20 letters, A and B. The pattern repeats from its first letter for all 1,000 turns.'),
    el('div', { class: 'pattern-row' }, input, runButton),
    el('div', { class: 'keys', role: 'group', 'aria-label': 'Add a letter or change the pattern' }, keyA, keyB, del, clear),
    message,
  );
  const box = el(
    'section',
    { class: 'box', 'aria-labelledby': 'box-heading' },
    el('h2', { id: 'box-heading' }, 'Try a pattern'),
    el('p', { class: 'rules' }, 'Every player starts with 100 chips. Each turn tosses one coin of the game the pattern names: a win adds a chip, a loss takes one.'),
    form,
  );

  main.replaceChildren(
    el('section', { class: 'intro', 'aria-label': 'The puzzle' }, el('p', { class: 'goal' }, GOAL_SENTENCE), el('p', { class: 'no-money' }, NO_MONEY), games),
    outcome,
    box,
  );

  // ---- State of this visit ----
  const results = new Map<string, Result>();
  let current: Result | null = null;
  let previous: Result | null = null;
  let ranA = false;
  let ranB = false;
  let ranMixed = false;
  let reveal: Reveal | null = null;
  let token = 0;

  const compute = (pattern: string, seed: number): Result => {
    const k = `${pattern}/${seed}`;
    const known = results.get(k);
    if (known) return known;
    const run = sim(pattern, seed);
    const ex = exactForPattern(pattern);
    const r: Result = {
      pattern,
      seed,
      run,
      drift: ex.drift,
      badShare: ex.badShare,
      verdict: verdictOf(ex.drift),
      averageShown: Math.round(finalAverage(run)),
    };
    results.set(k, r);
    return r;
  };

  const showResult = (r: Result) => {
    const verdictClass = r.verdict === 'Climbs' ? 'climbs' : r.verdict === 'Sinks' ? 'sinks' : 'flat';
    const parts: Node[] = [
      el('p', { class: 'result-head' }, el('span', { class: 'result-pattern' }, r.pattern), ' ', el('strong', { class: `verdict ${verdictClass}` }, r.verdict)),
      el('p', { class: 'result-drift' }, 'Drift: ', el('strong', {}, formatDrift(r.drift)), ' chips ', el('span', { class: 'label' }, '(exact, per 1,000 turns)')),
      el('p', { class: 'result-average' }, `Average of 1,000 players after 1,000 turns: ${r.averageShown} chips `, el('span', { class: 'label' }, '(a simulation of 1,000 players)')),
    ];
    if (luckHides(r.verdict, r.averageShown)) parts.push(el('p', { class: 'result-luck' }, LUCK_SENTENCE));
    result.replaceChildren(...parts);
  };

  const latestOf = (pattern: string) => [...results.values()].reverse().find((r) => r.pattern === pattern);

  const update = () => {
    const nudgeHadFocus = nudge.contains(document.activeElement);
    nudge.hidden = !(ranA && ranB && !ranMixed);
    // "Run ABB" hides itself once the mix has run: give the focus to the result, which does nothing on Enter, instead of
    // letting it fall to the page (R1.1-4).
    if (nudge.hidden && nudgeHadFocus) outcome.focus({ preventScroll: true });
    if (current) {
      chart.root.hidden = false;
      chart.draw({ A: latestOf('A')?.run, B: latestOf('B')?.run, current: current.run, previous: previous?.run });
    }
    const climbers = [...results.values()].filter((r) => r.verdict === 'Climbs');
    if (climbers.length > 0) {
      if (!reveal) {
        reveal = createReveal();
        box.after(reveal.root);
      }
      const about = current && isMixed(current.pattern) ? current : climbers.reduce((best, r) => (r.drift > best.drift ? r : best));
      reveal.show(about.pattern, about.badShare as number);
    }
  };

  const run = async (pattern: string) => {
    const mine = ++token;
    result.replaceChildren(el('p', { class: 'running' }, 'Running...'));
    await yieldToPaint();
    if (mine !== token) return;
    const r = compute(pattern, DEFAULT_SEED);
    if (!current || current.pattern !== r.pattern) {
      previous = current;
    }
    current = r;
    const only = onlyGame(pattern);
    if (only === 'A') ranA = true;
    else if (only === 'B') ranB = true;
    else ranMixed = true;
    showResult(r);
    update();
    // A block taller than the screen (the numbers open, a long pattern) is lined up by its top, so the verdict stays in
    // view; otherwise `nearest`, which moves nothing when the block already fits (R1.1-2, D-7).
    const tall = outcome.getBoundingClientRect().height > window.innerHeight;
    outcome.scrollIntoView?.({ block: tall ? 'start' : 'nearest', inline: 'nearest' });
  };

  const setMessage = (text: string) => {
    message.replaceChildren(document.createTextNode(text));
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  playA.addEventListener('click', () => void run('A'));
  playB.addEventListener('click', () => void run('B'));
  nudgeButton.addEventListener('click', () => {
    input.value = 'ABB';
    setMessage('');
    void run('ABB');
  });
  const append = (letter: string) => {
    input.value = input.value.replace(/\s+$/, '') + letter;
    setMessage('');
  };
  keyA.addEventListener('click', () => append('A'));
  keyB.addEventListener('click', () => append('B'));
  del.addEventListener('click', () => {
    input.value = input.value.replace(/\s+$/, '').slice(0, -1);
    setMessage('');
  });
  clear.addEventListener('click', () => {
    input.value = '';
    setMessage('');
  });
  input.addEventListener('input', () => setMessage(''));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const check = checkPattern(input.value);
    if (!check.ok) {
      // A new text node each time, so the same message said twice is announced twice.
      message.replaceChildren();
      setMessage(check.message);
      return;
    }
    setMessage('');
    input.value = check.pattern;
    void run(check.pattern);
  });

  return { run, results };
}
