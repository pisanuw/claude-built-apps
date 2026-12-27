/**
 * The page (SPEC section 5). Home: the goal sentence, "Play game A" and "Play game B", the result and the chart, the
 * pattern box, "Now mix them. Try ABB.", the goals, "Why does that work?" after a climb, and "Patterns you tried".
 * About (`#/about`). A run's address is `#/p/<pattern>[/<seed>]` (AC-16). Milestone 2 keeps the list of patterns tried
 * on the device (AC-21) and judges the goals on it (AC-23).
 *
 * Layout (AC-6, AC-7, AC-11, S2-2): the result, the nudge and the chart sit right under the two game buttons, so a
 * press of either leaves the buttons, the verdict and the whole chart in one screen at 375 x 667. After every run the
 * block is scrolled into view with `block: 'nearest'` and no smooth behaviour: from the game buttons nothing moves,
 * and from the pattern box below the chart the block's top comes to the top of the screen, at once.
 */
import { exactForPattern } from '../core/drift';
import { solvedBy } from '../core/goals';
import { addPattern, FULL_MESSAGE, MAX_LIST, removeForm, type AddResult } from '../core/list';
import { checkPattern, isMixed, onlyGame } from '../core/pattern';
import { BAD_LINK, parseRoute, patternHash } from '../core/route';
import { DEFAULT_SEED, type RandomSource } from '../core/rules';
import { finalAverage, simulate, simulateSeeing, type Run } from '../core/run';
import { strategyForm } from '../core/strategy';
import { formatDrift, LUCK_SENTENCE, luckHides, verdictOf, type Verdict } from '../core/verdict';
import { deviceListStore, LIST_KEY, NOT_KEPT_LINE } from '../lib/device-list';
import { createAbout } from './about';
import { createChart } from './chart';
import { el } from './dom';
import { createGoals } from './goals';
import { createList } from './list';
import { createReveal, type Reveal } from './reveal';

export const GOAL_SENTENCE = 'Two games. Each one loses chips. Mix them so your chips climb.';
export const NO_MONEY = 'Play chips only. No money.';
export const NUDGE = 'Now mix them. Try ABB.';
export const WHY = 'Why does that work?';
export const NOT_LISTED = 'This run is not in your list. Press Run to add it.';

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
  /** Where the signed-out list is kept (AC-21); `window.localStorage` by default, which may itself throw. */
  storage?: () => Storage | null;
  /** The step-by-step player's coin (AC-13); `Math.random` by default. */
  random?: RandomSource;
  /** A new seed for "New luck" (AC-17), 1 to 999999; a random one by default. */
  newSeed?: () => number;
}

export const SINGLES_SENTENCE = "One player's luck is wider than the effect. The average shows the drift.";

/** A seed from 1 to 999999 from the browser's random source. */
export function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] % 999999) + 1;
}

export interface App {
  /** Runs a pattern as the buttons do; resolves once the result is shown. */
  run(pattern: string, seed?: number): Promise<void>;
  results: ReadonlyMap<string, Result>;
  /** Shows the screen of the address's hash (the page calls it on load and on every hash change). */
  route(hash: string): Promise<void>;
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function mountApp(root: HTMLElement, options: AppOptions = {}): App {
  const yieldToPaint = options.yieldToPaint ?? defaultYield;
  const sim = options.simulate ?? ((p: string, s: number) => simulate(p, s));
  const store = deviceListStore(options.storage ?? (() => window.localStorage));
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
  // "New luck" and the single players (AC-17, AC-18), beside "Show the numbers".
  const newLuck = el('button', { type: 'button', class: 'secondary' }, 'New luck');
  const singlesToggle = el('button', { type: 'button', class: 'secondary', 'aria-pressed': 'false' }, 'Show 5 single players');
  const singlesNote = el('p', { class: 'singles-note', hidden: true }, SINGLES_SENTENCE);
  chart.tools.append(newLuck, singlesToggle);
  chart.tools.after(singlesNote);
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

  // ---- Goals, patterns tried, the links, the bad-link message, About ----
  const goals = createGoals();
  const tried = createList({
    run: (form) => {
      input.value = form;
      setMessage('');
      void run(form);
    },
    remove: (form) => removePattern(form),
  });
  const linkMessage = el('p', { class: 'link-message message', role: 'alert' });
  const home = el(
    'div',
    { class: 'home' },
    el('section', { class: 'intro', 'aria-label': 'The puzzle' }, el('p', { class: 'goal' }, GOAL_SENTENCE), el('p', { class: 'no-money' }, NO_MONEY), games),
    linkMessage,
    outcome,
    box,
    goals.root,
    tried.root,
    el('nav', { class: 'links', 'aria-label': 'More' }, el('a', { href: '#/about' }, 'About')),
  );
  const about = createAbout();
  main.replaceChildren(home, about);

  // ---- State of this visit ----
  const results = new Map<string, Result>();
  let current: Result | null = null;
  let previous: Result | null = null;
  let ranA = false;
  let ranB = false;
  let ranMixed = false;
  let reveal: Reveal | null = null;
  let token = 0;
  let list = store.load();

  const compute = (pattern: string, seed: number): Result => {
    const k = `${pattern}/${seed}`;
    const known = results.get(k);
    if (known) {
      // The map's order is the order of the last runs: a run met again moves to the end, so the chart's A and B lines
      // (latestOf) are the run just shown, not one "New luck" or a link with a seed made since (R3.1-1).
      results.delete(k);
      results.set(k, known);
      return known;
    }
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

  const whyButton = el('button', { type: 'button', class: 'secondary why-button' }, WHY);
  whyButton.addEventListener('click', () => {
    if (!reveal) return;
    // Instant in every browser and under reduced motion (no smooth behaviour), then the focus (AC-54).
    reveal.heading.scrollIntoView?.({ block: 'start' });
    reveal.heading.focus({ preventScroll: true });
  });

  const showResult = (r: Result, notes: { same: string | null; full: boolean; notListed: boolean }) => {
    const verdictClass = r.verdict === 'Climbs' ? 'climbs' : r.verdict === 'Sinks' ? 'sinks' : 'flat';
    const parts: Node[] = [
      el('p', { class: 'result-head' }, el('span', { class: 'result-pattern' }, r.pattern), ' ', el('strong', { class: `verdict ${verdictClass}` }, r.verdict)),
      // AC-53: under the verdict of every climb, inside the status region, so it is announced with the result.
      ...(r.verdict === 'Climbs' ? [el('p', { class: 'result-why' }, whyButton)] : []),
      el('p', { class: 'result-drift' }, 'Drift: ', el('strong', {}, formatDrift(r.drift)), ' chips ', el('span', { class: 'label' }, '(exact, per 1,000 turns)')),
      el('p', { class: 'result-average' }, `Average of 1,000 players after 1,000 turns: ${r.averageShown} chips `, el('span', { class: 'label' }, '(a simulation of 1,000 players)')),
    ];
    if (luckHides(r.verdict, r.averageShown)) parts.push(el('p', { class: 'result-luck' }, LUCK_SENTENCE));
    if (notes.same) parts.push(el('p', { class: 'result-same' }, `Same strategy as ${notes.same}`));
    if (notes.full) parts.push(el('p', { class: 'result-full' }, FULL_MESSAGE));
    if (notes.notListed) parts.push(el('p', { class: 'result-not-listed' }, NOT_LISTED));
    result.replaceChildren(...parts);
  };

  const latestOf = (pattern: string) => [...results.values()].reverse().find((r) => r.pattern === pattern);

  let seeingOn = false;
  let seeingCache: Run | null = null;
  /** The seeing player's run, seed 1, computed once (AC-14). */
  const seeingRun = () => (seeingCache ??= simulateSeeing(DEFAULT_SEED));
  let singlesOn = false;

  const update = () => {
    const nudgeHadFocus = nudge.contains(document.activeElement);
    // This visit's runs and, from milestone 2, the kept list (AC-11).
    const hasA = ranA || list.includes('A');
    const hasB = ranB || list.includes('B');
    const hasMixed = ranMixed || list.some(isMixed);
    nudge.hidden = !(hasA && hasB && !hasMixed);
    // "Run ABB" hides itself once the mix has run: give the focus to the result, which does nothing on Enter, instead of
    // letting it fall to the page (R1.1-4).
    if (nudge.hidden && nudgeHadFocus) outcome.focus({ preventScroll: true });
    // The chart shows once there is a run, or the seeing player's line alone (S2-5).
    if (current || seeingOn) {
      chart.root.hidden = false;
      newLuck.hidden = !current;
      singlesToggle.hidden = !current;
      const singles = singlesOn && current ? current.run.singles : [];
      singlesNote.hidden = singles.length === 0;
      chart.draw(
        { A: latestOf('A')?.run, B: latestOf('B')?.run, current: current?.run, previous: previous?.run, seeing: seeingOn ? seeingRun() : undefined },
        singles,
      );
    } else {
      // The seeing player's line switched off with no run of this visit: no chart until a run (section 5).
      chart.root.hidden = true;
    }
    // Climbers of this visit and of the kept list (AC-12): the reveal opens on a load whose list holds one.
    // This visit's climbers newest first (the order they were last shown, D-39), then the kept list's.
    const climbers: { pattern: string; drift: number; badShare: number | null }[] = [
      ...[...results.values()].reverse().filter((r) => r.verdict === 'Climbs'),
      ...list.map((f) => ({ pattern: f, ...exactForPattern(f) })).filter((c) => verdictOf(c.drift) === 'Climbs'),
    ];
    if (climbers.length > 0) {
      if (!reveal) {
        reveal = createReveal({
          random: options.random,
          onSeeing: (on) => {
            seeingOn = on;
            reveal!.seeingShown(on ? finalAverage(seeingRun()) : null);
            update();
          },
        });
        goals.root.after(reveal.root);
      }
      // The highest drift as the page shows it, to the tenth; of equal ones the first, so the one shown last: a rotation
      // of the same strategy (ABABB, BABAB) never takes over because of the order runs were kept in (R3.2-1).
      const tenths = (d: number) => Math.round(d * 10);
      const shown = current && isMixed(current.pattern) ? current : climbers.reduce((best, r) => (tenths(r.drift) > tenths(best.drift) ? r : best));
      reveal.show(shown.pattern, shown.badShare as number);
    }
  };

  /**
   * `fromAddress`: the run comes from opening an address (a load, a reload, Back or Forward, a restored tab, a typed or
   * followed link). Such a run adds to the list only when this history entry has not already run that strategy
   * (D-31): a fresh link counts as trying the pattern (D-23), but an entry the page ran before, and which may have
   * been removed since, never puts it back.
   */
  const run = async (pattern: string, seed: number = DEFAULT_SEED, fromAddress = false) => {
    const mine = ++token;
    result.replaceChildren(el('p', { class: 'running' }, 'Running...'));
    linkMessage.replaceChildren();
    await yieldToPaint();
    if (mine !== token) return;
    const r = compute(pattern, seed);
    if (!current || current.pattern !== r.pattern) {
      previous = current;
    }
    current = r;
    const only = onlyGame(pattern);
    if (only === 'A') ranA = true;
    else if (only === 'B') ranB = true;
    else ranMixed = true;
    // The list keeps the strategy form (AC-20); a full list refuses a new one, which then solves nothing. The list is
    // read again first, so the full-list check, "Same strategy as X", the goals' message and the write all work on
    // what is stored now, which another tab may have changed (R2.1-2).
    syncFromStore();
    const form = strategyForm(pattern);
    const ranHere = fromAddress && ranInThisEntry() === form;
    const added: AddResult = ranHere ? { list, outcome: list.includes(form) ? 'known' : 'skipped', form } : addPattern(list, pattern);
    if (added.outcome === 'added') {
      list = added.list;
      store.save(list);
      refreshList(true);
    }
    showResult(r, {
      same: added.form !== pattern ? added.form : null,
      // An entry whose run the full list refused, reopened, still gets the full-list message, not "Press Run" (R2.3-1).
      full: added.outcome === 'full' || (added.outcome === 'skipped' && list.length >= MAX_LIST),
      notListed: added.outcome === 'skipped' && list.length < MAX_LIST,
    });
    update();
    // The address follows each run (AC-16), without a new history entry, and the entry remembers that it ran this
    // strategy, which a reload, Back and Forward and a restored tab all bring back with it (D-31).
    history.replaceState({ ...historyState(), ran: form }, '', patternHash(pattern, seed));
    // A block taller than the screen (the numbers open, a long pattern) is lined up by its top, so the verdict stays in
    // view; otherwise `nearest`, which moves nothing when the block already fits (R1.1-2, D-7).
    const tall = outcome.getBoundingClientRect().height > window.innerHeight;
    outcome.scrollIntoView?.({ block: tall ? 'start' : 'nearest', inline: 'nearest' });
  };

  const historyState = (): Record<string, unknown> => (history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {});
  const ranInThisEntry = (): unknown => historyState().ran;

  const refreshList = (announce: boolean) => {
    tried.render(list);
    tried.notKept(store.persistent ? null : NOT_KEPT_LINE);
    goals.update(solvedBy(list), announce);
  };

  /** Takes the stored list as this tab's, drawing it (without announcing) when another tab changed it. */
  const syncFromStore = () => {
    const fresh = store.load();
    if (fresh.length === list.length && fresh.every((f, i) => f === list[i])) return false;
    list = fresh;
    refreshList(false);
    return true;
  };

  const removePattern = (form: string) => {
    // Read again first, so the write removes one form from what is stored now, not from this tab's old copy (R2.1-2).
    syncFromStore();
    const was = solvedBy(list);
    list = removeForm(list, form);
    // An address that names the removed strategy would run it again on a reload, on Back, or when the tab is reopened,
    // and put it back in the list: the address loses its pattern (R2.1-1).
    const shown = parseRoute(window.location.hash);
    if (shown.kind === 'pattern' && strategyForm(shown.pattern) === form) {
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
    }
    store.save(list);
    refreshList(false);
    const now = solvedBy(list);
    const reopened = [...was.keys()].filter((g) => !now.has(g)).length;
    // S2-8: the focus goes to the heading, and one status line names what was removed.
    tried.focusHeading();
    tried.say(`Removed ${form}.${reopened > 0 ? ` ${reopened === 1 ? 'One goal is' : `${reopened} goals are`} open again.` : ''}`);
    update();
  };

  const route = async (hash: string) => {
    const r = parseRoute(hash);
    // The bad-link message belongs to a bad address only (R2.1-3).
    if (r.kind !== 'bad-link') linkMessage.replaceChildren();
    const toAbout = r.kind === 'about';
    const wasAbout = !about.hidden;
    about.hidden = !toAbout;
    home.hidden = toAbout;
    if (toAbout) {
      (about.querySelector('h2') as HTMLElement).focus({ preventScroll: true });
      window.scrollTo?.(0, 0);
      return;
    }
    if (wasAbout) window.scrollTo?.(0, 0);
    if (r.kind === 'bad-link') {
      linkMessage.replaceChildren(document.createTextNode(BAD_LINK));
      return;
    }
    if (r.kind === 'pattern') {
      input.value = r.pattern;
      setMessage('');
      await run(r.pattern, r.seed, true);
    }
  };

  const setMessage = (text: string) => {
    message.replaceChildren(document.createTextNode(text));
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };

  newLuck.addEventListener('click', () => {
    if (!current) return;
    const seeds = options.newSeed ?? randomSeed;
    let seed = seeds();
    // A different seed from the one shown, so the luck is new.
    for (let i = 0; i < 5 && seed === current.seed; i++) seed = seeds();
    if (seed === current.seed) seed = (current.seed % 999999) + 1;
    input.value = current.pattern;
    setMessage('');
    void run(current.pattern, seed);
  });
  singlesToggle.addEventListener('click', () => {
    singlesOn = !singlesOn;
    singlesToggle.setAttribute('aria-pressed', String(singlesOn));
    update();
    // The sentence appears under the switch: bring it into view at once, moving nothing when it already is (AC-18).
    if (singlesOn) singlesNote.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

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

  refreshList(false);
  update();
  // Another tab changed the stored list: show it here too, without announcing (R2.1-2).
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== LIST_KEY) return;
    const before = list;
    if (!syncFromStore()) return;
    // Another tab removed the strategy this tab's address names: the address loses it too, as in removePattern.
    const shown = parseRoute(window.location.hash);
    if (shown.kind === 'pattern') {
      const form = strategyForm(shown.pattern);
      if (before.includes(form) && !list.includes(form)) history.replaceState(history.state, '', window.location.pathname + window.location.search);
    }
    update();
  });

  return { run, results, route };
}
