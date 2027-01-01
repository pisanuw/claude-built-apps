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
import { addPattern, byDrift, cleanList, FULL_MESSAGE, MAX_LIST, removeForm, type AddResult } from '../core/list';
import { checkPattern, isMixed, onlyGame } from '../core/pattern';
import { BAD_LINK, parseRoute, patternHash } from '../core/route';
import { DEFAULT_SEED, type RandomSource } from '../core/rules';
import { finalAverage, simulate, simulateSeeing, type Run } from '../core/run';
import { challengeText, patternLink } from '../core/share';
import { strategyForm } from '../core/strategy';
import { formatDrift, LUCK_SENTENCE, luckHides, verdictOf, type Verdict } from '../core/verdict';
import { deviceListStore, LIST_KEY, NOT_KEPT_LINE } from '../lib/device-list';
import { forgetLast, type LastRun } from '../lib/last-run';
import type { AccountApi } from '../lib/patterns-api';
import { track } from '../lib/track';
import { createAbout } from './about';
import { createAdminScreen, createDataScreen, type Person } from './account-screens';
import { createChart } from './chart';
import { el } from './dom';
import { createGoals } from './goals';
import { createList } from './list';
import { createReveal, type Reveal } from './reveal';
import { createCopier } from './share';

export const GOAL_SENTENCE = 'Two games. Each one loses chips. Mix them so your chips climb.';
export const NO_MONEY = 'Play chips only. No money.';
export const NUDGE = 'Now mix them. Try ABB.';
export const WHY = 'Why does that work?';
export const NOT_LISTED = 'This run is not in your list. Press Run to add it.';
export const LOADING_PATTERNS = 'Loading your patterns...';
export const NOT_LOADED = 'Your patterns could not be loaded.';
export const NOT_SAVED = 'That pattern was not saved.';
export const NOT_REMOVED = 'That pattern was not removed.';
/** AC-31's "not saved" message for the patterns of this browser that a yes did not add (AC-57). */
export const NOT_ADDED = 'The patterns from this browser were not saved.';

/** The words for device patterns that did not fit in the account's 500 at sign-in (S2-4). */
export function didNotFit(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'pattern' : 'patterns'} from this device did not fit in your list of 500. Remove some and run them again to keep them.`;
}

export type { Person };

/** The signed-in side of the page (milestone 4): the person, and their data through the Data API. */
export interface AccountLink {
  api: AccountApi;
  /** Calls back with the person now and on every change (the sign-in library's events); returns the unsubscribe. */
  subscribe(cb: (person: Person | null) => void): () => void;
  /** The platform's "Delete my account" control, for `#/data`; `personId` is the person the screen shows, and nobody else is deleted. */
  deleteAccount?: (onDone: (message: string) => void, personId: string) => HTMLElement;
}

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
  /** Sign-in (a build with the Supabase values): the person and their data. Without it the page is signed out. */
  account?: AccountLink;
  /** Where the last run waits for a sign-in to come back (AC-32); `window.sessionStorage` by default. */
  session?: () => Storage | null;
  /** A build with sign-in: runs wait to be added until it has said who is there (D-59). main.ts sets it. */
  signIn?: boolean;
  /**
   * With `signIn`: a session is stored, or a sign-in is coming back, so the visitor may be someone. Until sign-in
   * answers, this browser's signed-out list is not drawn, counted or revealed (R5.1-5).
   */
  mayBeSignedIn?: boolean;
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
  route(hash: string, opts?: { first?: boolean }): Promise<void>;
  /** The run shown, for the sign-in that leaves the page (AC-32). */
  shown(): LastRun | null;
  /** Sign-in has loaded: the page follows the person from now on. */
  connect(link: AccountLink): void;
  /** Sign-in could not load: the page goes on signed out, and runs that waited go to the device. */
  signInUnavailable(): void;
}

const defaultYield = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** This page load's id, for the `held` mark of a history entry (R5.1-7). */
const pageId = () => Math.random().toString(36).slice(2, 10);

export function mountApp(root: HTMLElement, options: AppOptions = {}): App {
  const yieldToPaint = options.yieldToPaint ?? defaultYield;
  const sim = options.simulate ?? ((p: string, s: number) => simulate(p, s));
  const store = deviceListStore(options.storage ?? (() => window.localStorage));
  const PAGE_ID = pageId();
  /** Sign-in, when the build has it; main.ts connects it once its module has loaded (App.connect). */
  let account: AccountLink | null = null;
  const session = () => {
    try {
      return (options.session ?? (() => window.sessionStorage))();
    } catch {
      return null;
    }
  };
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

  // ---- Send it on (AC-36, AC-37): the shown run's link, under the result; the challenge, under the list ----
  const shareLink = createCopier({
    label: 'Copy link to this pattern',
    boxLabel: 'Link to this pattern',
    className: 'share-pattern',
    text: () => (current ? patternLink(current.pattern, current.seed) : ''),
    copied: () => track({ name: 'link_copied', props: { kind: 'pattern' } }),
  });
  const share = el('div', { class: 'send-on', hidden: true }, shareLink.root);
  const challenge = createCopier({
    label: 'Challenge a friend',
    boxLabel: 'Challenge to send',
    className: 'share-challenge',
    text: () => challengeText(list),
    copied: () => track({ name: 'link_copied', props: { kind: 'challenge' } }),
  });

  // ---- Goals, patterns tried, the links, the bad-link message, About ----
  const goals = createGoals({ solved: (goal) => track({ name: 'goal_solved', props: { goal } }) });
  const tried = createList({
    run: (form) => {
      input.value = form;
      setMessage('');
      void run(form);
    },
    remove: (form) => removePattern(form),
    add: () => addFromBrowser(),
    keep: () => keepInBrowser(),
  });
  const linkMessage = el('p', { class: 'link-message message', role: 'alert' });
  const home = el(
    'div',
    { class: 'home' },
    el('section', { class: 'intro', 'aria-label': 'The puzzle' }, el('p', { class: 'goal' }, GOAL_SENTENCE), el('p', { class: 'no-money' }, NO_MONEY), games),
    linkMessage,
    outcome,
    share,
    box,
    goals.root,
    tried.root,
    el('nav', { class: 'links', 'aria-label': 'More' }, el('a', { href: '#/about' }, 'About'), el('a', { href: '#/data' }, 'My data')),
  );
  let about = createAbout();
  const dataScreen = createDataScreen({
    person: () => person,
    // "Delete my data in this app" waits for a yes on its way to answer, so the deletion comes after it and nothing
    // comes back afterwards; if the person changed meanwhile, nothing is deleted (R5.1-1).
    api: () => {
      if (!account) return null;
      const api = account.api;
      return {
        ...api,
        deleteMyData: async (user: string) => {
          await addingDone;
          if (person?.id !== user) throw new Error('the person changed');
          return api.deleteMyData(user);
        },
      };
    },
    deviceCount: () => store.load().length,
    // On a load that may be someone's, My data waits for sign-in's answer too (R5.F1-4).
    pending: () => deviceHidden,
    clearDevice: () => {
      store.save([]);
      if (!person) {
        list = [];
        afterEmptied();
      }
    },
    onDeleted: () => {
      // The browser's signed-out patterns stay (they may be another person's), and nothing of them is added without a
      // new yes: a yes whose adding failed is forgotten, so the question is asked again (AC-57; corrects D-49).
      list = [];
      if (browserAnswer === 'yes' && !addingFromBrowser) browserAnswer = 'none';
      afterEmptied();
    },
    deleteAccount: (onDone, personId) => account?.deleteAccount?.(onDone, personId) ?? null,
  });
  const adminScreen = createAdminScreen({ person: () => person, api: () => account?.api ?? null });
  tried.root.append(challenge.root);
  main.replaceChildren(home, about, dataScreen.root, adminScreen.root);

  // ---- State of this visit ----
  const results = new Map<string, Result>();
  let current: Result | null = null;
  let previous: Result | null = null;
  let ranA = false;
  let ranB = false;
  let ranMixed = false;
  let reveal: Reveal | null = null;
  let token = 0;
  /** True until sign-in answers on a load that may be someone's (R5.1-5): the device's list stays out of sight. */
  let deviceHidden = options.signIn === true && options.mayBeSignedIn === true;
  let list = deviceHidden ? [] : store.load();
  /** The people (by id, '' for nobody) for whom this page sent `why_shown`: once each (R5.1-5). */
  const whySent = new Set<string>();
  // ---- The person (milestone 4) ----
  /** The signed-in person, or null; `known` once the sign-in library has said who it is. */
  let person: Person | null = null;
  let known = false;
  /** Raised at every change of person: an answer that comes back for an older one is dropped (AC-30). */
  let generation = 0;
  /** The people whose visit this page recorded (S2-1): once per person per page. */
  const touched = new Set<string>();
  const removing = new Set<string>();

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
        const who = person?.id ?? '';
        if (!whySent.has(who)) {
          whySent.add(who);
          track({ name: 'why_shown' });
        }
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
  const run = async (pattern: string, seed: number = DEFAULT_SEED, fromAddress = false, beforePaint = false) => {
    const mine = ++token;
    result.replaceChildren(el('p', { class: 'running' }, 'Running...'));
    linkMessage.replaceChildren();
    // The page's first run, from the address it was opened at, is computed before the first paint: a "Running..." line
    // painted first would be pushed down by the result and the chart, moving the pattern box and the goals off the
    // screen on a slow phone (R6.1-1, AC-47). Every later run paints "Running..." first.
    if (!beforePaint) await yieldToPaint();
    if (mine !== token) return;
    const r = compute(pattern, seed);
    // Counted with the pattern's length and verdict only, never the pattern or the seed (AC-39).
    track({ name: 'pattern_run', props: { length: pattern.length, verdict: r.verdict } });
    share.hidden = false;
    shareLink.reset();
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
    // Signed in, the list is the account's, and the database is the judge of a save.
    // In a build with sign-in, until sign-in has said who is there the run is not added anywhere: it waits, and goes to
    // the device (nobody) or the account (someone) when the answer comes, so a signed-in person's run never lands on
    // the device and an already-solved goal is never announced (AC-30, Manager's re-check at 6a3540d, D-59).
    const unknown = signInPending();
    if (!person && !unknown) syncFromStore();
    const form = strategyForm(pattern);
    const ranHere = fromAddress && ranInThisEntry() === form;
    const added: AddResult = ranHere
      ? { list, outcome: list.includes(form) ? 'known' : 'skipped', form }
      : unknown
        ? { list, outcome: 'known', form }
        : addPattern(list, pattern);
    if (unknown && !ranHere) {
      // A later run of a form already held takes its place, so the line its answer brings goes under the run shown (R4.F1-3).
      const held = beforeSignIn.find((w) => w.form === form);
      if (held) held.r = r;
      else beforeSignIn.push({ form, r });
    }
    if (added.outcome === 'added') {
      if (person && accountLoading) {
        // The account's list is not there yet: the save waits for it, so a pattern it already has is neither sent nor
        // announced as new (R4.1-9).
        if (!waiting.some((w) => w.form === form)) waiting.push({ form, r });
      } else if (person) {
        // Into the list once the account has it (AC-29): a refused or failed save says so under the result (AC-31).
        saveToAccount(form, r);
      } else {
        list = added.list;
        store.save(list);
        refreshList(true);
      }
    }
    // A run from its address that was not added is judged again when the list it belongs to arrives (R4.1-1), even
    // when the list on screen held it then (the device's, before the account's).
    shownAdd = { r, form, skipped: added.outcome === 'skipped' || ranHere };
    showResult(r, {
      same: added.form !== pattern ? added.form : null,
      // An entry whose run the full list refused, reopened, still gets the full-list message, not "Press Run" (R2.3-1).
      full: added.outcome === 'full' || (added.outcome === 'skipped' && list.length >= MAX_LIST),
      notListed: added.outcome === 'skipped' && list.length < MAX_LIST,
    });
    update();
    // The address follows each run (AC-16), without a new history entry, and the entry remembers that it ran this
    // strategy, which a reload, Back and Forward and a restored tab all bring back with it (D-31).
    // A run that only waits for sign-in is marked `held`: a reload before the answer treats it as a fresh link again,
    // so the pattern is not lost (R4.F1-2); the mark goes once sign-in has answered.
    const { held: _held, ...rest } = historyState();
    void _held;
    history.replaceState({ ...rest, ran: form, ...(unknown && !ranHere ? { held: PAGE_ID } : {}), ...answeredState() }, '', patternHash(pattern, seed));
    // A block taller than the screen (the numbers open, a long pattern) is lined up by its top, so the verdict stays in
    // view; otherwise `nearest`, which moves nothing when the block already fits (R1.1-2, D-7).
    const tall = outcome.getBoundingClientRect().height > window.innerHeight;
    outcome.scrollIntoView?.({ block: tall ? 'start' : 'nearest', inline: 'nearest' });
  };

  /** The shown run's list judgement: a run from its address that did not add (D-31) is judged again when the list changes. */
  let shownAdd: { r: Result; form: string; skipped: boolean } | null = null;
  /**
   * Says again whether the shown run is in the list, once the list is the one it belongs to (R4.1-1): a reload of a
   * run's address is judged before sign-in has said who is there, against the device's list, and the account's list
   * arrives later. Only the "not in your list" and full-list lines of such a run change.
   */
  const renote = () => {
    if (!shownAdd || !shownAdd.skipped || current !== shownAdd.r) return;
    result.querySelector('.result-not-listed')?.remove();
    result.querySelector('.result-full')?.remove();
    if (list.includes(shownAdd.form)) return;
    result.append(list.length >= MAX_LIST ? el('p', { class: 'result-full' }, FULL_MESSAGE) : el('p', { class: 'result-not-listed' }, NOT_LISTED));
  };

  const historyState = (): Record<string, unknown> => (history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {});
  /**
   * The page loads of this tab that heard sign-in's answer (R6.1-5), learned from the entries this load shows and carried
   * in each of them (`answered` in the history state, at most 20 ids), so a reload knows them without any storage key.
   */
  const answeredLoads = new Set<string>();
  const learnAnswered = () => {
    const a = historyState().answered;
    if (Array.isArray(a)) for (const id of a) if (typeof id === 'string') answeredLoads.add(id);
  };
  const answeredState = (): { answered?: string[] } => (answeredLoads.size > 0 ? { answered: [...answeredLoads].slice(-20) } : {});
  const stampAnswered = () => {
    if (answeredLoads.size === 0) return;
    const now = historyState().answered;
    const want = answeredState().answered!;
    if (Array.isArray(now) && now.length === want.length && want.every((id, i) => now[i] === id)) return;
    history.replaceState({ ...historyState(), ...answeredState() }, '', window.location.href);
  };
  learnAnswered();
  /** The strategy this history entry ran, unless that run was only held for sign-in's answer (R4.F1-2). */
  const ranInThisEntry = (): unknown => {
    const { held, ran } = historyState();
    // A held mark counts as a fresh link only while this page's sign-in has not answered: a reload of the entry before
    // the answer keeps the pattern (R4.F1-2), and once this page knows who is there, a mark left on any entry, by this
    // page or an earlier load, never puts a removed pattern back nor adds one for the next person (R5.1-7, R5.F1-1).
    // A mark written by a load that heard sign-in's answer is never a fresh link, even while this load's sign-in is
    // still pending: Back on a reloaded page must not save a removed pattern for the next person (R6.1-5).
    if (held !== undefined && signInPending() && !answeredLoads.has(String(held))) return undefined;
    return ran;
  };

  const refreshList = (announce: boolean) => {
    tried.render(list);
    // Signed in, the account keeps the list, whatever this browser keeps.
    tried.notKept(person || store.persistent ? null : NOT_KEPT_LINE);
    goals.update(solvedBy(list), announce);
    // "Challenge a friend" names the best of the saved patterns' drifts (AC-37).
    challenge.root.hidden = list.length === 0;
    challenge.reset();
    ask();
  };

  /** Takes the stored list as this tab's, drawing it (without announcing) when another tab changed it. */
  const syncFromStore = () => {
    const fresh = store.load();
    if (fresh.length === list.length && fresh.every((f, i) => f === list[i])) return false;
    list = fresh;
    refreshList(false);
    return true;
  };

  /** Saves a form to the account; on success it joins the list and the goals (announced). */
  const saveToAccount = (form: string, r: Result) => {
    const api = account!.api;
    const mine = generation;
    // The row names the person it is saved for (R5.1-4), and goes with their token (D-81).
    api.save(person!.id, [form]).then(
      (answer) => {
        if (mine !== generation) return;
        // A "not saved" line for this pattern, under the result or in the list's note, has had its answer (R4.1-6).
        saveNotes.get(form)?.remove();
        saveNotes.delete(form);
        if (answer === 'full') {
          // Another device filled the list: AC-20's message, under this run's result while it is shown, else in the
          // list's note, naming the pattern (R4.1-7).
          if (current === r) {
            if (!result.querySelector('.result-full')) result.append(el('p', { class: 'result-full' }, FULL_MESSAGE));
          } else {
            tried.note(`full:${form}`, `${FULL_MESSAGE} ${form} was not saved.`);
          }
          return;
        }
        if (list.includes(form)) return;
        list = [...list, form];
        refreshList(true);
        update();
      },
      () => {
        if (mine !== generation) return;
        const again = el('button', { type: 'button', class: 'secondary try-again' }, 'Try again');
        const shown = current === r;
        const line = el(shown ? 'p' : 'span', { class: shown ? 'result-not-saved' : 'note-not-saved' }, shown ? `${NOT_SAVED} ` : `${form}: ${NOT_SAVED} `, again);
        again.addEventListener('click', () => {
          line.remove();
          saveNotes.delete(form);
          // While the account's list loads, the retry waits for it like a new run, so the load's answer cannot drop a
          // save that answered first (R4.2-4).
          if (accountLoading) {
            if (!waiting.some((w) => w.form === form)) waiting.push({ form, r });
          } else {
            saveToAccount(form, r);
          }
        });
        saveNotes.get(form)?.remove();
        saveNotes.set(form, line);
        if (shown) {
          result.querySelector('.result-not-saved')?.remove();
          result.append(line);
        } else {
          tried.note(`save:${form}`, line);
        }
      },
    );
  };
  /** Each pattern's "not saved" line, so its answer can take it away wherever it is. */
  const saveNotes = new Map<string, HTMLElement>();
  /** Runs made before sign-in answered (a build with sign-in), waiting to be added once it has (D-59). */
  let beforeSignIn: { form: string; r: Result }[] = [];
  /** True in a build with sign-in until its first answer, and while its module has not connected. */
  const signInPending = () => !known && (options.signIn === true || account !== null);
  /** True while the account's list loads; runs meanwhile wait in `waiting` for it (R4.1-9). */
  let accountLoading = false;
  let waiting: { form: string; r: Result }[] = [];
  /** Sends the saves that waited for the account's list: only of patterns it does not have. */
  const sendWaiting = () => {
    const due = waiting.filter((w) => !list.includes(w.form));
    waiting = [];
    for (const w of due) saveToAccount(w.form, w.r);
  };

  const removePattern = (form: string) => {
    if (person) {
      removeFromAccount(form);
      return;
    }
    // Read again first, so the write removes one form from what is stored now, not from this tab's old copy (R2.1-2).
    syncFromStore();
    applyRemoval(form);
  };

  /** Signed in: the account deletes it first; then the list shows it gone (AC-29), or says it was not (AC-31). */
  const removeFromAccount = (form: string) => {
    if (removing.has(form)) return;
    removing.add(form);
    const mine = generation;
    // Only this pattern's own line, and the full-list lines that a removal cures, go (R4.2-3).
    tried.note(`remove:${form}`);
    tried.clearNotes('full:');
    account!.api.remove(person!.id, form).then(
      () => {
        removing.delete(form);
        if (mine === generation && list.includes(form)) applyRemoval(form);
      },
      () => {
        removing.delete(form);
        if (mine !== generation) return;
        const again = el('button', { type: 'button', class: 'secondary try-again' }, 'Try again');
        again.addEventListener('click', () => removeFromAccount(form));
        tried.note(`remove:${form}`, `${NOT_REMOVED} `, again);
      },
    );
  };

  const applyRemoval = (form: string) => {
    const was = solvedBy(list);
    list = removeForm(list, form);
    // An address that names the removed strategy would run it again on a reload, on Back, or when the tab is reopened,
    // and put it back in the list: the address loses its pattern (R2.1-1).
    const shown = parseRoute(window.location.hash);
    if (shown.kind === 'pattern' && strategyForm(shown.pattern) === form) {
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
    }
    if (!person) store.save(list);
    refreshList(false);
    const now = solvedBy(list);
    const reopened = [...was.keys()].filter((g) => !now.has(g)).length;
    // S2-8: the focus goes to the heading, and one status line names what was removed.
    tried.focusHeading();
    tried.say(`Removed ${form}.${reopened > 0 ? ` ${reopened === 1 ? 'One goal is' : `${reopened} goals are`} open again.` : ''}`);
    update();
  };

  /** After the list was emptied by "Delete my data" or "Clear the patterns on this device". */
  const afterEmptied = () => {
    const shown = parseRoute(window.location.hash);
    // As after "Remove": an address that names a deleted pattern would put it back on a reload (R2.1-1).
    if (shown.kind === 'pattern') history.replaceState(history.state, '', window.location.pathname + window.location.search);
    tried.clearNotes();
    refreshList(false);
    update();
  };

  /**
   * Everything this visit showed, cleared at a sign-out or a change of person (AC-30): the runs, the chart, the
   * result's notes, the reveal, the box, the address, the messages. Nothing of the last person stays on screen, and a
   * run in progress is dropped.
   */
  const resetVisit = () => {
    token++;
    results.clear();
    current = null;
    previous = null;
    shownAdd = null;
    ranA = ranB = ranMixed = false;
    seeingOn = false;
    singlesOn = false;
    singlesToggle.setAttribute('aria-pressed', 'false');
    result.replaceChildren();
    share.hidden = true;
    shareLink.reset();
    chart.root.hidden = true;
    chart.clear();
    reveal?.root.remove();
    reveal = null;
    input.value = '';
    setMessage('');
    linkMessage.replaceChildren();
    tried.say('');
    // The entry forgets its run and any held mark, but keeps the loads that heard sign-in's answer: without them, Back
    // on a later load whose sign-in is pending would take this tab's old held marks for fresh links (R6.2-2, D-79).
    if (parseRoute(window.location.hash).kind === 'pattern') history.replaceState(answeredLoads.size > 0 ? answeredState() : null, '', window.location.pathname + window.location.search);
  };

  /** The sign-in library's person, now and at every change (AC-28, AC-29, AC-30, S2-1). */
  const setPerson = (p: Person | null) => {
    const id = p?.id ?? null;
    // The library says SIGNED_IN again whenever the tab is shown, and refreshes tokens: the same person changes nothing.
    if (known && id === (person?.id ?? null)) return;
    const had = person;
    const early = known ? [] : beforeSignIn;
    beforeSignIn = [];
    known = true;
    // This load has heard sign-in's answer: its held marks are no fresh links from now on, in this load or a later one
    // of this tab (R6.1-5). The entry shown carries the list, and so does every entry this load shows from now on.
    answeredLoads.add(PAGE_ID);
    stampAnswered();
    deviceHidden = false;
    generation++;
    person = p ? { id: p.id, email: p.email } : null;
    forgetLast(session());
    removing.clear();
    saveNotes.clear();
    accountLoading = false;
    listLoaded = false;
    addingFromBrowser = false;
    waiting = [];
    // A question or a yes belongs to the person it was put to: it goes at any change (AC-57).
    browserAnswer = 'none';
    tried.clearNotes();
    tried.question(null);
    if (had) resetVisit();
    // Sign-in has answered: the run this entry holds is no longer only held (R4.F1-2).
    if (historyState().held !== undefined) {
      const { held: _held, ...rest } = historyState();
      void _held;
      history.replaceState(rest, '', window.location.href);
    }
    if (person) {
      if (!touched.has(person.id)) {
        touched.add(person.id);
        // A failure is silent: the game works without it (S2-1).
        account!.api.touchVisit(person.id).catch(() => undefined);
      }
      loadAccount();
      // Runs made before sign-in answered wait for the account's list like runs made while it loads (D-56), except a
      // pattern this browser's signed-out list holds: that one may be another person's, so it is counted in the
      // question and joins only on "Add them" (AC-55, Manager's K3, D-69).
      const device = store.load();
      for (const w of early) {
        if (device.includes(w.form)) {
          // Not saved: the run shown says so once the account's list is there, if the account lacks it (R5.F1-3).
          if (current === w.r) shownAdd = { r: w.r, form: w.form, skipped: true };
        } else if (!waiting.some((x) => x.form === w.form)) {
          waiting.push(w);
        }
      }
    } else {
      tried.loading(null);
      list = store.load();
      // The browser's list first, drawn without a word: on a load that hid it, its goals were solved on an earlier
      // visit and are not news (R5.F1-2). Then the runs made before sign-in answered go to the device, as they would
      // have at once without sign-in, and only what they add is announced.
      refreshList(false);
      let addedEarly = false;
      for (const w of early) {
        const a = addPattern(list, w.form);
        if (a.outcome === 'added') {
          list = a.list;
          addedEarly = true;
        } else if (a.outcome === 'full' && current === w.r && !result.querySelector('.result-full')) {
          result.append(el('p', { class: 'result-full' }, FULL_MESSAGE));
        }
      }
      if (addedEarly) store.save(list);
      refreshList(addedEarly);
      update();
      renote();
    }
    // A shown screen is drawn for the person now; a hidden one is emptied, so neither the last person's "Signed in as"
    // nor the admin's list of people stays in the page (R6.1-4). It is drawn again when it is opened.
    for (const screen of [dataScreen, adminScreen]) {
      if (screen.root.hidden) screen.clear();
      else screen.show();
    }
  };

  /**
   * Loads the account's list (AC-29). The patterns kept in this browser are not added by themselves: once the list is
   * there, the page asks (AC-55), and adds them only on that person's yes (AC-56). A failure offers "Try again"
   * (AC-31). Saves that answer while it loads are kept beside what it reads (R4.2-4).
   */
  const loadAccount = () => {
    const api = account!.api;
    const who = person!.id;
    const mine = generation;
    tried.note('load');
    // Nothing of the device list is shown as the account's while it loads: nor its climbers in the reveal, unless a run
    // of this visit opened it (AC-55).
    accountLoading = true;
    listLoaded = false;
    list = [];
    if (reveal && ![...results.values()].some((x) => x.verdict === 'Climbs')) {
      reveal.root.remove();
      reveal = null;
      seeingOn = false;
    }
    tried.loading(LOADING_PATTERNS);
    refreshList(false);
    update();
    api.load(who).then(
      (rows) => {
        if (mine !== generation) return;
        const saved = cleanList(rows);
        accountLoading = false;
        listLoaded = true;
        tried.loading(null);
        // A save that answered during the load (a "Try again" of an earlier save) is in the account too.
        list = [...saved, ...list.filter((f) => !saved.includes(f))].slice(0, MAX_LIST);
        refreshList(false);
        update();
        renote();
        sendWaiting();
      },
      () => {
        if (mine !== generation) return;
        accountLoading = false;
        tried.loading(null);
        refreshList(false);
        sendWaiting();
        const again = el('button', { type: 'button', class: 'secondary try-again' }, 'Try again');
        again.addEventListener('click', () => loadAccount());
        tried.note('load', `${NOT_LOADED} `, again);
      },
    );
  };

  // ---- The patterns kept in this browser, at a sign-in (CR-2: AC-55 to AC-57) ----
  /** True once the account's list has loaded for the person now. */
  let listLoaded = false;
  /** The person's answer on this page: none yet, "Keep them on this browser", or "Add them". */
  let browserAnswer: 'none' | 'kept' | 'yes' = 'none';
  let addingFromBrowser = false;
  /**
   * Forms that an add on its way takes from this browser (a yes given, its save not answered yet). They are left out
   * of any question, so a yes counts only for the person who gave it, whoever signs in next (AC-57, R4.2-2).
   */
  const leaving = new Set<string>();
  /** The browser's signed-out patterns that the account does not have, and that no yes is taking. */
  const takenElsewhere = (f: string) => {
    const at = leavingElsewhere.get(f);
    return at !== undefined && Date.now() - at < 60_000;
  };
  const browserOnly = () => store.load().filter((f) => !list.includes(f) && !leaving.has(f) && !takenElsewhere(f));

  /** Puts the question, or takes it away, for the person and list now (AC-55): N counts the ones the account lacks. */
  function ask() {
    if (!person || !listLoaded || browserAnswer !== 'none') {
      tried.question(null);
      return;
    }
    const n = browserOnly().length;
    tried.question(n > 0 ? n : null);
  }

  /** "Keep them on this browser": nothing is added; asked again at a later sign-in or page load (AC-56). */
  const keepInBrowser = () => {
    if (!person) return;
    browserAnswer = 'kept';
    tried.question(null);
    tried.focusHeading();
  };

  /** "Add them": as AC-29 says, with S2-4's rule past 500, on this person's yes (AC-56). */
  const addFromBrowser = () => {
    if (!person || !listLoaded || browserAnswer !== 'none') return;
    browserAnswer = 'yes';
    tried.question(null);
    tried.focusHeading();
    sendFromBrowser();
  };

  const sendFromBrowser = () => {
    const api = account!.api;
    const mine = generation;
    tried.note('browser');
    const reading = store.load().filter((f) => !leaving.has(f) && !takenElsewhere(f));
    const extra = byDrift(reading.filter((f) => !list.includes(f)));
    const take = extra.slice(0, Math.max(0, MAX_LIST - list.length));
    for (const f of reading) leaving.add(f);
    // Other tabs of this browser leave them out of their question too, until this answers (R5.1-3).
    tabs?.postMessage({ leaving: reading });
    addingFromBrowser = true;
    const settled = () => {
      for (const f of reading) leaving.delete(f);
      tabs?.postMessage({ settled: reading });
      if (mine === generation) addingFromBrowser = false;
    };
    const again = () => {
      const b = el('button', { type: 'button', class: 'secondary try-again' }, 'Try again');
      b.addEventListener('click', () => sendFromBrowser());
      return b;
    };
    const owner = person!.id;
    const sent = (take.length > 0 ? api.save(owner, take) : Promise.resolve('saved' as const)).then(
      (answer) => {
        settled();
        if (answer === 'full') {
          // Another device filled the account meanwhile: nothing was added, and the patterns stay in this browser,
          // with "Try again" on the same yes once there is room (R5.1-2).
          if (mine === generation) tried.note('browser', `${FULL_MESSAGE} ${NOT_ADDED} `, again());
          ask();
          return;
        }
        // The account has every pattern read from this browser now (S2-4 drops the rest): they leave it, even if the
        // person changed while the save was on its way, so they are not shown signed out nor asked about for the next
        // person (R4.1-4, R4.2-2). The list is read again, so a pattern run signed out meanwhile stays.
        const now = store.load();
        const rest = now.filter((f) => !reading.includes(f));
        if (rest.length !== now.length) store.save(rest);
        if (!person) {
          list = rest;
          refreshList(false);
          update();
        }
        if (mine !== generation) {
          ask();
          return;
        }
        list = [...list, ...take.filter((f) => !list.includes(f))].slice(0, MAX_LIST);
        refreshList(true);
        update();
        renote();
        const left = extra.length - take.length;
        if (left > 0) tried.note('full:fit', `${FULL_MESSAGE} ${didNotFit(left)}`);
      },
      () => {
        settled();
        // At a change of person the yes is forgotten: the patterns stay, and whoever is signed in may be asked.
        if (mine !== generation) {
          ask();
          return;
        }
        // AC-57: they stay in this browser, with "Try again", which adds them on the same yes.
        tried.note('browser', `${NOT_ADDED} `, again());
      },
    );
    addingDone = sent;
  };
  /** The last yes's save and its answer, which "Delete my data in this app" waits for (R5.1-1). */
  let addingDone: Promise<unknown> = Promise.resolve();
  /**
   * The other tabs of this browser (R5.1-3): a yes on its way here takes its patterns out of their question too, and
   * gives them back when it answers. Nothing is stored; a tab opened meanwhile does not hear it.
   */
  const tabs: BroadcastChannel | null = typeof BroadcastChannel === 'function' ? new BroadcastChannel('two-losing-games') : null;
  /** Forms another tab's yes is taking, with when each was heard; forgotten after a minute if no answer is heard. */
  const leavingElsewhere = new Map<string, number>();
  if (tabs) {
    tabs.onmessage = (e: MessageEvent) => {
      const data = e.data as { leaving?: unknown; settled?: unknown } | null;
      const forms = (v: unknown) => (Array.isArray(v) ? v.filter((f): f is string => typeof f === 'string') : []);
      for (const f of forms(data?.leaving)) leavingElsewhere.set(f, Date.now());
      for (const f of forms(data?.settled)) leavingElsewhere.delete(f);
      ask();
    };
  }

  const route = async (hash: string, opts: { first?: boolean } = {}) => {
    const r = parseRoute(hash);
    learnAnswered();
    stampAnswered();
    // The bad-link message belongs to a bad address only (R2.1-3).
    if (r.kind !== 'bad-link') linkMessage.replaceChildren();
    // One screen at a time: About, My data, the admin's list, or the game.
    const screens = { about, data: dataScreen.root, admin: adminScreen.root } as const;
    const wasAway = Object.values(screens).some((x) => !x.hidden);
    const away = r.kind === 'about' || r.kind === 'data' || r.kind === 'admin' ? r.kind : null;
    for (const [k, x] of Object.entries(screens)) x.hidden = k !== away;
    home.hidden = away !== null;
    if (away) {
      if (away === 'data') dataScreen.show();
      if (away === 'admin') adminScreen.show();
      const heading = away === 'about' ? (about.querySelector('h2') as HTMLElement) : away === 'data' ? dataScreen.heading : adminScreen.heading;
      heading.focus({ preventScroll: true });
      window.scrollTo?.(0, 0);
      return;
    }
    if (wasAway) window.scrollTo?.(0, 0);
    if (r.kind === 'bad-link') {
      linkMessage.replaceChildren(document.createTextNode(BAD_LINK));
      return;
    }
    if (r.kind === 'pattern') {
      input.value = r.pattern;
      setMessage('');
      await run(r.pattern, r.seed, true, opts.first === true);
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

  if (deviceHidden) tried.loading(LOADING_PATTERNS);
  refreshList(false);
  update();
  // Another tab changed the stored list: show it here too, without announcing (R2.1-2).
  window.addEventListener('storage', (e) => {
    if (e.key !== null && e.key !== LIST_KEY) return;
    // Signed in, the list is the account's: the device's signed-out list is not shown, but the question follows it
    // (another tab's yes took them, for one). Before sign-in answers on a load that may be someone's, nothing.
    if (person) {
      ask();
      return;
    }
    if (deviceHidden) return;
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

  const connect = (link: AccountLink) => {
    if (account) return;
    account = link;
    // About now says the account's rows and the second services sentence (AC-52).
    const next = createAbout({ signIn: true });
    next.hidden = about.hidden;
    about.replaceWith(next);
    about = next;
    link.subscribe((p) => setPerson(p));
  };
  if (options.account) connect(options.account);

  return {
    run,
    results,
    route,
    connect,
    signInUnavailable: () => {
      if (!known && !account) setPerson(null);
    },
    shown: () => (current ? { pattern: current.pattern, seed: current.seed } : null),
  };
}
