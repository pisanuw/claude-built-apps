/**
 * Today (`#/`, SPEC section 4): today's five, one at a time. Read the program, optionally "Show the first turn",
 * choose a stake, bet "It stops" or "It never stops"; then the bonus guess or "Just run it"; the run (or "Skip to the
 * result"); the result with the chips and the referee's proof, and "Check it yourself"; "Next program"; after the
 * fifth, the day card. Since milestone 3 the other routes: `#/more` (endless programs, AC-30), `#/p/<id>` (one shared
 * program, AC-31), `#/why` (Contrary, AC-32) and `#/nobody` (the Collatz problem, AC-33); any other route opens Today.
 *
 * The day record in storage is the truth: a bet is written as it is placed (open) and again when its bonus is chosen
 * or skipped (settled); a reload settles an open bet as "Just run it" (AC-13). Two tabs follow each other (D-17).
 */
import { loadBank, type Puzzle } from '../core/bank';
import { BONUS_WORDS, bonusesFor, rightBonus, type Bonus } from '../core/bonus';
import { allowedStakes, BONUS_CHIPS, chipsDelta, replay, STAKES } from '../core/chips';
import { dayDate, dayEnd, dayNumber, dayOfDate, moreOrder, todaysFive } from '../core/day';
import { APP_URL, MSG, bonusResultWords, crowdWords, inTodayWords, pastSetWords, saidWords, shareText, streakWords, chipsWords, countdownWords, cutShortWords, setWords, firstTurnWords, lockedWords, placeWords, proofSentences, ranWords, rightWords, runEndWords, runTurnWords } from '../core/messages';
import { numberWords } from '../core/numbers';
import { JARS, type Program } from '../core/program';
import { holdsBig, startOf, step, type Position } from '../core/interpret';
import { judge, neverStops, type Verdict } from '../core/referee';
import { CARD_NOTE, WORDS_TITLE, WORD_RULES, lineWords, otherwiseWords, programSentences } from '../core/render';
import { browserStore, dailyBets, dayKeyOf, freshDay, putPastBet, readDay, readPast, settleOpen, storedDay, writeDay, type Bet, type DayRecord, type KV, type Owner, type Side } from '../lib/day-store';
import { memoryCrowd, readCounted, readSaid, SAID_KEY, writeCounted, writeSaid, type Crowd } from '../lib/crowd';
import { moreKeyOf, readMore, streakOf, writeMore, type MoreBet, type MoreRecord } from '../lib/more-store';
import { checkPanel, lastCheckTurn } from './check';
import { el, clear } from './dom';
import { nobodyScreen } from './nobody';
import { defaultSchedule, lastTurnShown, playRun, type RunPlayer, type Schedule } from './run';
import { aboutScreen } from './about';
import { whyScreen } from './why';
import { defaultJudge, type Judge, type Judged, type Judging } from './judge';
import { jarPicture, jarWords, sizeFor } from './jar';
import { makeForm } from './make';
import { decodeProgram, encodeProgram } from '../core/challenge';
import { EXAMPLE } from '../core/make';
import type { Cloud } from '../lib/cloud';
import { betOfRow, dequeue, enqueue, readQueue, rowKey, rowOfDaily, rowOfMore, type ResultRow } from '../lib/saves';
import { privacyScreen, recordScreens } from './record';
import { dropOwner, historyRows } from '../lib/history';

export interface AppOptions {
  /** The puzzles to draw today's five from (the bank by default). */
  bank?: unknown;
  /** The clock (milliseconds since 1970, UTC). */
  now?: () => number;
  store?: KV;
  /** The run's timer (setTimeout by default). */
  schedule?: Schedule;
  /** Whether the visitor asks for reduced motion (the media query by default). */
  reducedMotion?: () => boolean;
  /** The day card's countdown timer (setTimeout by default). */
  clock?: Schedule;
  /** The share sheet and the clipboard ("Share my score"; `navigator` by default). */
  nav?: ShareNav;
  /** The crowd counts (AC-27; counts in memory by default: main.ts gives the Data API when the build has it). */
  crowd?: Crowd;
  /** The crowd call's time limit (setTimeout by default). */
  crowdTimer?: Schedule;
  /** The referee for "Make your own" and a challenge (a Web Worker with the 10-second limit by default; AC-35). */
  judge?: Judge;
  /** The analytics call (`window.hintwise?.track` by default; AC-38). */
  track?: Track;
  /** The signed-in person, or null for the guest (the default): whose records the page plays and shows (AC-40). */
  person?: Person | null;
  /** The signed-in person's history in the database (AC-40 to AC-43, AC-45, AC-46); none for the guest. */
  cloud?: Cloud | null;
  /** The timer of the 3-second wait for the person's record (setTimeout by default; AC-40). */
  recordWait?: Schedule;
  /** Saves a file the person downloads (a link to a blob by default; AC-42). */
  download?: (name: string, text: string) => void;
  /**
   * A sign-in is stored and has not been read yet (R5.1-4): the page waits under "Checking your record..." with no
   * side buttons, and My record and the admin panel wait too, until `release()` (or a page for the person replaces it).
   */
  hold?: boolean;
  /** The build has sign-in (main.ts: the public Supabase values): a signed-out My record says what it is for. */
  signInOffered?: boolean;
}

/** A signed-in person: their account id and email. */
export interface Person {
  id: string;
  email: string | null;
}

/** An analytics event: a name and a few plain values, never a program, a code or a typed number (AC-38). */
export type Track = (name: string, props?: Record<string, string | number | boolean>) => void;

/** How long Today's side buttons wait for the person's record of the day (AC-40, "Another device"). */
export const RECORD_MS = 3000;

/** How long the crowd line waits for an answer before it says the count could not be reached (AC-29). */
export const CROWD_MS = 5000;
/** How far ahead of this page's clock another tab's "pending" may be stamped and still be waited for (R3.2-1). */
export const CLOCK_SKEW_MS = 1000;

/** The parts of `navigator` that "Share my score" uses (AC-26). */
export interface ShareNav {
  share?: (data: { text?: string; url?: string }) => Promise<void>;
  canShare?: (data: { text?: string; url?: string }) => boolean;
  clipboard?: { writeText(text: string): Promise<void> };
}

export interface App {
  /** The day record as it stands (for tests). */
  record(): DayRecord | null;
  /**
   * The person is changing (AC-40, "Whose records"): a side this page locked and has not settled is settled for its
   * owner as "Just run it" (queued if it cannot be sent). Call `stop` next.
   */
  leave(): void;
  /** "Delete my account" answered that the account is gone: this browser drops its records and writes no more (AC-43). */
  forget(): void;
  /**
   * The person's records in this browser changed under the page (the guest's bets moved in at "Yes"): take the day
   * record as another tab's write, read the "More programs" bets again, and send what is queued (R5.1-6).
   */
  sync(): void;
  /** The stored sign-in has been read (or the wait is over): the page plays (R5.1-4). */
  release(): void;
  /** Ends the page: its listeners, timers and runs; nothing it started draws again. */
  stop(): void;
}

const SET_SIZE = 5;

/** The page's routes (SPEC section 4): hash routes; an unknown one opens Today. */
export type Route =
  | { name: 'today' }
  | { name: 'more' }
  | { name: 'p'; id: string }
  | { name: 'why' }
  | { name: 'nobody' }
  | { name: 'make' }
  | { name: 'c'; code: string }
  | { name: 'stats' }
  | { name: 'privacy' }
  | { name: 'about' }
  | { name: 'admin' };

/**
 * Each screen's browser title, "<screen> · Will It Stop?" (CR-12, AC-54). A title never holds a program, a challenge's
 * code or its answer: the shared and challenge screens have fixed names.
 */
export const SCREEN_TITLES: Record<Route['name'], string> = {
  today: 'Today',
  more: 'More programs',
  p: 'A shared program',
  make: 'Make your own',
  c: 'A friend\u2019s challenge',
  nobody: 'The one nobody knows',
  why: 'Why?',
  stats: 'My record',
  privacy: 'Privacy',
  about: 'About',
  admin: 'Admin',
};
export const titleOf = (r: Route): string => `${SCREEN_TITLES[r.name]} \u00b7 Will It Stop?`;

export function routeOf(hash: string): Route {
  const h = hash.replace(/^#/, '');
  if (h === '/more') return { name: 'more' };
  if (h === '/why') return { name: 'why' };
  if (h === '/nobody') return { name: 'nobody' };
  if (h === '/make') return { name: 'make' };
  if (h === '/stats') return { name: 'stats' };
  if (h === '/privacy') return { name: 'privacy' };
  if (h === '/about') return { name: 'about' };
  if (h === '/admin') return { name: 'admin' };
  const m = /^\/p\/(.*)$/.exec(h);
  if (m) return { name: 'p', id: m[1] };
  const c = /^\/c\/(.*)$/.exec(h);
  if (c) return { name: 'c', code: c[1] };
  return { name: 'today' };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Today's line, as index.html paints it first: the two sentences and the link to `#/about` (CR-11, AC-53). */
const introLine = () => el('p', { class: 'intro' }, `${MSG.intro} `, el('a', { href: '#/about', class: 'intro-about' }, MSG.whatIsThis));

export function mountApp(root: HTMLElement, opts: AppOptions = {}): App {
  const main = root.querySelector<HTMLElement>('#main') ?? root.appendChild(el('main', { id: 'main' }));
  /**
   * The page's one polite live region, outside the screen that draws again: it says once how a run ended (AC-48), and
   * never a turn. The focus goes to the result heading, which says whether the bet was right (AC-15).
   */
  const runSaid = root.appendChild(el('p', { class: 'visually-hidden run-said', 'aria-live': 'polite' }));
  const sayRunEnd = (v: Verdict) => {
    runSaid.textContent = runEndWords(v, lastTurnShown(v));
  };
  /**
   * The region holds a run's words only while its result is on the screen: the next program, another result, another
   * screen, another tab moving the day on, or a fresh start empties it. Every bet comes after one of these, so the
   * region never speaks of an old run, and every run's end is a change (R6.1-5, D-82).
   */
  const hush = () => {
    runSaid.textContent = '';
  };
  const store = opts.store ?? browserStore();
  /** Whose records this page plays and shows: the guest, or the signed-in account (AC-40, "Whose records"). */
  const person = opts.person ?? null;
  const owner: Owner = person?.id ?? 'guest';
  const now = opts.now ?? Date.now;
  const schedule = opts.schedule ?? defaultSchedule;
  const clock = opts.clock ?? defaultSchedule;
  const nav: ShareNav = opts.nav ?? (typeof navigator === 'undefined' ? {} : (navigator as ShareNav));
  const crowd = opts.crowd ?? memoryCrowd();
  const crowdTimer = opts.crowdTimer ?? defaultSchedule;
  let judgeWith: Judge | null = opts.judge ?? null;
  /** The referee, made when first needed (a worker is started only for "Make your own" and a challenge). */
  const judgeNow = (p: Program): Judging => (judgeWith ??= defaultJudge())(p);
  const track: Track = opts.track ?? ((name, props) => window.hintwise?.track?.(name, props));
  /** A bet on a bank program settled here (AC-38): its tier, side and whether it was right, nothing else. */
  const trackBet = (p: Puzzle, side: Side, right: boolean) => track('bet', { tier: p.tier, side, right });
  const cloud = person ? (opts.cloud ?? null) : null;
  const recordWait = opts.recordWait ?? defaultSchedule;
  /** True while Today waits, at most RECORD_MS, for the person's daily rows of the set's day (AC-40, "Another device"). */
  let checkingRecord = opts.hold === true;
  /** Waiting for a stored sign-in to be read (R5.1-4). */
  let holding = opts.hold === true;
  /**
   * True while this page's day record is expected in storage (written at load, at each bet). A record missing then
   * was removed by "Delete my history" or "Delete my account" in another tab of this person, or by "Yes" for the
   * guest: the page starts afresh instead of writing its old record back (R5.1-1).
   */
  let written = false;
  /** The person's saved rows, once read: "More programs" skips their programs, and a link shows their result. */
  let savedRows: ResultRow[] = [];
  /** True once "Delete my account" removed this person here: nothing more is written for them (AC-43). */
  let forgotten = false;
  /** True once the page has ended (stop): nothing it started draws again. */
  let stopped = false;
  let flushing = false;

  /** A settled bet of the signed-in person: queued in this browser for that account, then sent (AC-40, "Saving"). */
  function saveRow(row: ResultRow) {
    if (!person || forgotten || stopped) return;
    enqueue(store, person.id, row);
    void flush();
  }

  /**
   * Sends the account's queued saves, oldest first, each once per pass, while this person is signed in here. Saved, a
   * duplicate (23505: the database's copy then replaces the browser's), the daily bound (`daily_limit`) and a row the
   * database can never take (`rejected`) each leave the queue; a failed one stays for the next load or sign-in, and
   * the rows after it are still tried. Rows queued while a pass runs are sent in the same pass.
   */
  async function flush() {
    if (!cloud || !person || flushing || forgotten || stopped) return;
    flushing = true;
    const tried = new Set<string>();
    try {
      // Only while this page is the signed-in person's: the client is shared, and after a change of person it holds
      // the next person's session (the insert names the account too, so the database refuses a row sent so).
      for (;;) {
        const next = readQueue(store, person.id).find((r) => !tried.has(rowKey(r)));
        if (!next || forgotten || stopped) break;
        tried.add(rowKey(next));
        const answer = await cloud.save(next);
        if (forgotten || stopped) break;
        if (answer.kind === 'failed') continue;
        // The queue may have been emptied meanwhile ("Delete my history"): only a row still there leaves it.
        dequeue(store, person.id, next);
        if (answer.kind === 'duplicate' && answer.row) applySaved(answer.row);
      }
    } finally {
      flushing = false;
    }
  }

  /** The database's copy of a bet replaces this browser's (AC-40: a save refused as a duplicate). */
  function applySaved(row: ResultRow) {
    if (row.mode === 'more') {
      more = readMore(store, owner);
      const i = more.played.findIndex((b) => b.id === row.puzzle_id);
      if (i < 0 || (more.played[i].side === row.side && more.played[i].correct === row.correct)) return;
      more = { ...more, played: more.played.map((b, k) => (k === i ? { ...b, side: row.side, correct: row.correct } : b)) };
      writeMore(store, more);
    } else if (!savedDaily(row, adopt('write'))) return;
    if (!player) draw();
  }

  /**
   * `applySaved` for a daily row, after taking another tab's newer record (`took`), as every writer of the day record
   * does first (R5.F1-1). Says whether the page has something new to draw.
   */
  function savedDaily(row: ResultRow, took: boolean): boolean {
    const n = dayOfDate(row.day);
    const i = record.ids.indexOf(row.puzzle_id);
    const own = n === record.day ? record.bets[i] : undefined;
    if (!own) {
      pastTakes(row, n);
      return took;
    }
    if (own.open) return took;
    // A bet takeKept copied from the past results is there too: both copies take the database's (R5.3-2).
    pastTakes(row, n);
    const bet = { ...betOfRow(row, own.at), at: own.at };
    if (sameJson(bet, own)) return took;
    record = { ...record, bets: record.bets.map((b, k) => (k === i ? bet : b)) };
    save();
    return true;
  }

  /** The past results' copy of the row's program on day `n`, if they hold one, takes the database's (AC-40). */
  function pastTakes(row: ResultRow, n: number) {
    const past = readPast(store, owner).days.find((d) => d.day === n)?.bets.find((b) => b.id === row.puzzle_id);
    if (past) putPastBet(store, owner, n, { ...betOfRow(row, past.at), at: past.at });
  }

  /**
   * The person's daily rows of the set's day, read at load and at sign-in (each is a new page for the person): a
   * program with a row shows as bet, with the database's copy; the next program is the first without a bet. Says
   * whether the record changed (AC-40, "Another device").
   */
  function applyDaily(rows: ResultRow[]): boolean {
    if (forgotten) return false;
    const date = dayDate(record.day);
    const mine = new Map(rows.filter((r) => r.mode === 'daily' && r.day === date).map((r) => [r.puzzle_id, r]));
    if (mine.size === 0) return false;
    // Another tab's newer record first, as every writer of the day record does: the rows go onto it, and a write from
    // a tab that is behind never makes another tab's record shorter (R5.F1-1).
    const took = adopt('write');
    // Their crowd counts were sent where they were bet: no record_bet for them here.
    markCounted([...mine.keys()]);
    // A bet "Yes" kept in the past results of this day, taken into the day record or not yet, takes the row too (R5.3-2).
    for (const row of mine.values()) pastTakes(row, record.day);
    const bets: Bet[] = [];
    for (let i = 0; i < SET_SIZE; i++) {
      const row = mine.get(record.ids[i]);
      const own = record.bets[i];
      if (row) {
        const theirs = betOfRow(row, own?.at ?? new Date(now()).toISOString());
        bets.push(own && !own.open && sameJson({ ...theirs, at: own.at }, own) ? own : theirs);
      } else if (own) bets.push(own);
      else break;
    }
    if (sameJson(bets, record.bets)) return took;
    const at = bets.at(-1)?.open ? bets.length - 1 : Math.min(SET_SIZE, Math.max(record.at, bets.length));
    record = { ...record, bets, at };
    // The rows may bring the day up to a bet "Yes" kept in the past results: it shows as bet (R5.2-1, round 3).
    takeKept();
    save();
    return true;
  }

  /**
   * At load and at sign-in, for a signed-in person: `touch_person()`, the queued saves, and the person's daily rows of
   * the set's day, while Today's side buttons wait, at most RECORD_MS, under "Checking your record..."; a later answer
   * is applied when it comes. Then every saved row, for "More programs" and shared links (S3-1's paged reader).
   */
  function startRecordCheck() {
    if (!cloud) return;
    void cloud.touch().catch(() => undefined);
    void flush();
    checkingRecord = true;
    const redraw = () => {
      if (player || forgotten || stopped) return;
      if (main.contains(document.activeElement)) focusAfter = route.name === 'today' ? (record.at < SET_SIZE ? 'program' : 'day') : 'screen';
      draw();
    };
    const stopWait = recordWait(() => {
      if (!checkingRecord) return;
      checkingRecord = false;
      redraw();
    }, RECORD_MS);
    void cloud.daily(dayDate(record.day)).then(
      (rows) => {
        stopWait();
        if (stopped) return;
        const waited = checkingRecord;
        checkingRecord = false;
        if (applyDaily(rows) || waited) redraw();
      },
      () => {
        stopWait();
        if (!checkingRecord) return;
        checkingRecord = false;
        redraw();
      },
    );
    // The saved rows can change the program offered, or put a result in place of the side buttons: the redraw keeps
    // the focus on its control only when that control and the program are still there (R6.1-3).
    readSaved();
  }

  /** Every saved row of the person, for "More programs" and shared links (S3-1's paged reader). */
  function readSaved(redraw: () => void = () => (player || moreRunning !== null || forgotten || stopped ? undefined : drawKeepingFocus())) {
    if (!cloud) return;
    void cloud.all().then(
      (rows) => {
        if (forgotten || stopped) return;
        savedRows = rows;
        markCounted(rows.map((r) => r.puzzle_id));
        if (route.name === 'more' || route.name === 'p') redraw();
      },
      () => undefined,
    );
  }

  /** Marks programs counted in the crowd without a call: their bets were counted where they were made. */
  function markCounted(ids: number[]) {
    const counted = readCounted(store);
    const before = counted.size;
    ids.forEach((id) => counted.add(id));
    if (counted.size !== before) writeCounted(store, counted);
  }
  /** Programs whose result shows here while another tab's `record_bet` for them is out: their line waits for it. */
  const waiting = new Map<number, { side: Side; cancel: () => void }>();
  /** Each write of an answer to storage, numbered so that every one is a change. */
  let saidCount = 0;
  const reducedMotion =
    opts.reducedMotion ?? (() => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const showError = () => {
    clear(main);
    main.append(introLine(), el('p', { class: 'error', role: 'alert' }, MSG.readError));
  };

  let bank: Puzzle[];
  let set: Puzzle[];
  let record: DayRecord;
  /** The puzzles of `ids`, or null when one is not in the bank. */
  const puzzlesOf = (ids: number[]): Puzzle[] | null => {
    const out = ids.map((id) => bank.find((b) => b.id === id));
    return out.every((p) => p !== undefined) ? (out as Puzzle[]) : null;
  };
  /** The crowd line of each program this page has asked about: its words once answered, or null while counting. */
  const crowdSaid = new Map<number, string | null>();

  /**
   * Marks a program counted in this browser, unless it already is, and says whether this page marked it (and so
   * must send `record_bet`). The mark is written before the day record that shows the bet's result to other tabs,
   * so a tab that follows that write finds the program counted and only reads (AC-28; acceptance/m2.md).
   */
  function claim(id: number): boolean {
    const counted = readCounted(store);
    if (counted.has(id)) return false;
    writeCounted(store, counted.add(id));
    // With the mark, also before the day record: the call is out, so a tab that follows waits for its answer (R3.1-3).
    writeSaid(store, id, { at: now(), pending: true }, ++saidCount + now());
    return true;
  }

  /**
   * A bet just settled in this page (the bonus, "Just run it", another tab's open bet run here, or one settled at
   * load): its program is counted now, not when its result is drawn, so a bet whose result this browser never
   * shows is counted too (R2.1-3). Call it before the write that stores the settled bet.
   */
  function countSettled(id: number, side: Side) {
    if (!crowdSaid.has(id) && claim(id)) void ask(id, side, true);
  }

  /**
   * The crowd line under a result (AC-27 to AC-29): "Counting the other bets..." until the call this page made for
   * the program answers. `record_bet` for a program not yet counted (a bet from before milestone 2, or one whose call
   * failed); for a program another tab is sending right now, that tab's answer (R2.2-1); else `puzzle_tally` at once
   * (R3.1-3). One call per program and page.
   */
  function crowdLine(p: Puzzle, side: Side): HTMLElement {
    if (!crowdSaid.has(p.id)) {
      if (claim(p.id)) void ask(p.id, side, true);
      else {
        const said = readSaid(store).get(p.id);
        // A call out for less than 5 s. One stamped more than CLOCK_SKEW_MS ahead of this clock (a clock that was
        // ahead, then corrected) is not waited for (R3.2-1); within it, two tabs' clocks may simply differ a little.
        const age = said ? now() - said.at : -Infinity;
        if (said && 'pending' in said && age >= -CLOCK_SKEW_MS && age < CROWD_MS) waitForAnswer(p.id, side, said.at);
        else void ask(p.id, side, false);
      }
    }
    return el('p', { class: 'crowd', role: 'status', 'data-puzzle': String(p.id) }, crowdSaid.get(p.id) ?? MSG.counting);
  }

  /**
   * A program whose `record_bet` another tab sent at `at` and has not yet answered: its answer, with the bet in it, is
   * shown here when it comes (R2.2-1). If the call failed, or nothing comes within CROWD_MS of `at` (that tab closed,
   * say), this page asks `puzzle_tally` itself.
   */
  function waitForAnswer(id: number, side: Side, at: number) {
    crowdSaid.set(id, null);
    const cancel = crowdTimer(() => {
      waiting.delete(id);
      void ask(id, side, false);
    }, Math.min(CROWD_MS, CROWD_MS - (now() - at)));
    waiting.set(id, { side, cancel });
  }

  const onSaid = (e: Event) => {
    if (!(e instanceof StorageEvent) || e.key !== SAID_KEY) return;
    const all = readSaid(store);
    for (const [id, w] of [...waiting]) {
      const said = all.get(id);
      // Still out, or its entry lost to two tabs rewriting the list at once: wait on, the timer ends it (R3.2-4 (b)).
      if (!said || 'pending' in said) continue;
      w.cancel();
      waiting.delete(id);
      if ('stops' in said) show(id, crowdWords(said.stops, said.forever));
      else void ask(id, w.side, false);
    }
  };

  function show(id: number, said: string) {
    crowdSaid.set(id, said);
    if (stopped) return;
    main.querySelector(`.crowd[data-puzzle="${id}"]`)?.replaceChildren(said);
  }

  /**
   * One call: `record_bet` when this page marked the program, else `puzzle_tally`. A failure, or no answer within
   * CROWD_MS (the request is aborted, and a late answer ignored), says "The crowd count could not be reached." and a
   * failed `record_bet` unmarks the program, so the next view after a reload sends it again (AC-28, AC-29 as CR-3
   * words them).
   */
  async function ask(id: number, side: Side, first: boolean) {
    crowdSaid.set(id, null);
    const ac = new AbortController();
    const cancel = crowdTimer(() => ac.abort(), CROWD_MS);
    let said: string;
    try {
      const t = await (first ? crowd.record(id, side, ac.signal) : crowd.tally(id, ac.signal));
      if (ac.signal.aborted) throw new Error('too late');
      said = crowdWords(t.stops, t.forever);
      if (first) writeSaid(store, id, { at: now(), stops: t.stops, forever: t.forever }, ++saidCount + now());
    } catch {
      if (first) {
        const counted = readCounted(store);
        counted.delete(id);
        writeCounted(store, counted);
        writeSaid(store, id, { at: now(), failed: true }, ++saidCount + now());
      }
      said = MSG.crowdFailed;
    }
    cancel();
    show(id, said);
  }

  /**
   * Opens day `day`: a record of it already in storage, with its five ids, if they are all in the bank; else a fresh
   * record of today's five, written. At load (`settleOwn`) a bet left open is this page's own, from before the
   * reload, and counts as "Just run it" (AC-13); from "New programs are ready" an open bet is another tab's, and stays
   * open there (R2.1-1).
   */
  function openDay(day: number, settleOwn: boolean, write = true) {
    const stored = readDay(store, day, owner);
    // A day already begun keeps its five ids. If one is no longer in the bank, the day starts again from the bank
    // (D-8, D-18): an error a reload cannot clear would leave the player stuck until 00:00 UTC.
    const kept = stored && puzzlesOf(stored.ids);
    if (stored && kept) {
      set = kept;
      written = true;
      record = settleOwn ? settleOpen(stored) : stored;
      if (record !== stored) {
        const last = record.bets[record.bets.length - 1];
        countSettled(last.id, last.side);
        trackBet(set[record.bets.length - 1], last.side, last.correct);
        writeDay(store, record, now());
        saveRow(rowOfDaily(last, record.day));
        if (record.at === SET_SIZE) track('day_done', { chips: replay(record.bets).after });
      }
    } else {
      // An earlier day's bet left open goes to the past results as "Just run it" with this write (writeDay): it is
      // settled now, so it is counted now, the mark first, as a reload on its own day would count it (R3.2-2).
      const before = storedDay(store, owner);
      const last = before !== null && before < day ? readDay(store, before, owner)?.bets.at(-1) : undefined;
      if (last?.open) {
        countSettled(last.id, last.side);
        const settled: Bet = { ...last };
        delete settled.open;
        saveRow(rowOfDaily(settled, before!));
      }
      set = todaysFive(bank, day);
      record = freshDay(day, set.map((p) => p.id), owner);
      if (write) writeDay(store, record, now());
      written = write;
    }
  }

  try {
    bank = loadBank(opts.bank);
    openDay(dayNumber(now()), true);
  } catch {
    showError();
    return { record: () => null, leave: () => undefined, forget: () => undefined, sync: () => undefined, release: () => undefined, stop: () => undefined };
  }

  const verdicts = new Map<number, Verdict>();
  const verdictOf = (p: Puzzle): Verdict => {
    let v = verdicts.get(p.id);
    if (!v) verdicts.set(p.id, (v = judge(p.program)));
    return v;
  };

  let stake = 10;
  /** The puzzle whose result is reopened from the day card, or null. */
  let reopened: number | null = null;
  let focusAfter: 'program' | 'result' | 'day' | 'bonus' | 'run' | 'firstTurn' | 'screen' | null = null;
  /** True from the fifth settled bet until the page draws something else: the fifth result shows above the day card. */
  let justFinished = false;
  /**
   * A program this tab tried to bet on after another tab had already bet it and moved on: its result shows (with
   * the notice) until "Next program" takes this tab to where the day is.
   */
  let shown: number | null = null;
  /**
   * The program whose bet another tab made or replaced (D-17, D-19): its screen says so until this tab leaves it.
   * Tied to the program, not to one drawing, since one bet in another tab sends two storage events (open, then settled).
   */
  let noticeOn: number | null = null;
  /** The bets this tab placed, by program: the notice is for a bet of this tab's own that another tab replaced (R1b.1-3). */
  const placed = new Map<number, string>();
  const betKey = (b: Bet) => `${b.id}|${b.side}|${b.stake}|${b.at}`;
  /** This tab's step on the current program after the side tap: the bonus guess, then the run. */
  let phase: 'bonus' | 'run' | null = null;
  let player: RunPlayer | null = null;
  /**
   * The program whose first turn is shown (AC-9), the one whose "Check it yourself" is open (AC-12), and the jars at
   * the last turn the run showed, kept beside that program's result in this page. Each is keyed by `keyOf`: today's
   * program by its place, a "More programs" or shared one by its id.
   */
  let firstTurnOf: string | null = null;
  let checkOf: string | null = null;
  /** The last frame of each program's run, by key, so a More run does not take today's (R3.1-5 (b)). */
  const ranTo = new Map<string, { turn: number; pos: Position }>();
  /** The route shown (SPEC section 4). */
  let route: Route = { name: 'today' };
  /** A shared link to one of today's five brought the player here: "This one is number K of today's five." (AC-31). */
  let linkNotice: number | null = null;
  /** "More programs" and shared-program bets (AC-30, AC-31); the program More shows with its result until "Next program". */
  let more: MoreRecord = readMore(store, owner);
  let moreShown: number | null = null;
  /** The program More last drew for a bet; and the one it shows because another tab bet it there (with the notice). */
  let moreOffered: number | null = null;
  let moreElsewhere: number | null = null;
  /** A "More programs" or shared program whose run is playing (its id). */
  let moreRunning: number | null = null;

  /**
   * Writes the day record, unless this person's record was deleted elsewhere since this page last had it: then
   * nothing is written, whatever path got here, and the page starts afresh (R5.1-1). Says whether it wrote.
   */
  const save = () => {
    if (deletedElsewhere()) {
      queueMicrotask(() => {
        if (!stopped && deletedElsewhere()) startAfresh();
      });
      return false;
    }
    written = true;
    return writeDay(store, record, now());
  };
  /** The key of today's program at place `i`, and of a "More programs" or shared program (`firstTurnOf`, `checkOf`, `ranTo`). */
  const todayKey = (i: number) => `t${i}`;
  const moreKey = (id: number) => `m${id}`;
  /** The day card's countdown, while one shows. */
  let cancelCountdown: (() => void) | null = null;

  /**
   * Takes the stored record when another tab has moved this day further, and says whether it did. Before a write
   * (`write`), the newer record has more bets, or as many and a later place, or settles the bet this tab has open.
   * On a storage event (`event`), the stored record is the newest write by another tab, so any record of this day
   * that differs and has at least as many bets is taken: two tabs betting in the same second end on one bet (D-19).
   */
  function adopt(mode: 'write' | 'event'): boolean {
    const stored = readDay(store, record.day, owner);
    if (!stored || sameJson(stored, record)) return false;
    const mine = record.bets[record.bets.length - 1];
    const theirs = stored.bets[stored.bets.length - 1];
    const newer =
      mode === 'event'
        ? stored.bets.length >= record.bets.length
        : stored.bets.length > record.bets.length ||
          (stored.bets.length === record.bets.length && (stored.at > record.at || (mine?.open === true && theirs?.open !== true)));
    const puzzles = newer ? puzzlesOf(stored.ids) : null;
    if (!puzzles) return false;
    const i = record.at;
    // A bet this tab placed on the program it shows was replaced by another tab's: say so. A bet this tab only
    // watched (another tab's, then its bonus) gives no notice (R1b.1-3).
    const own = placed.get(i);
    if (own !== undefined && stored.bets[i] && betKey(stored.bets[i]) !== own) noticeOn = i;
    set = puzzles;
    record = stored;
    // The stored record is now this page's: if it goes, it was deleted elsewhere (R5.1-1, round 2).
    written = true;
    return true;
  }

  /**
   * A bet of this day that "Yes" put in the account's past results, because it could not take its place in the day
   * record then (after a bet answered "No", or behind the account's open bet: R5.1-3, R5.1-6), joins the day record
   * as soon as the day reaches its program. It then shows as bet and is never offered again; its row is already
   * queued or saved (R5.2-1). Says whether the record changed (the caller writes it).
   *
   * One bet, the one of the program the page is on and has not bet: the page shows its result, and "Next program"
   * takes the next, as if it had been bet here. The place stays on it, as `readDay` requires of every stored record
   * (`at` is the last bet or the one after it), and the fifth moves the place to the day card, as a fifth bet placed
   * here does (AC-14; R5.3-1). No crowd count, event or row: they were sent when the bet was placed.
   */
  function takeKept(): boolean {
    const i = record.at;
    if (i >= SET_SIZE || record.bets.length !== i) return false;
    const b = readPast(store, owner).days.find((d) => d.day === record.day)?.bets.find((x) => x.id === record.ids[i]);
    if (!b) return false;
    if (i === SET_SIZE - 1) justFinished = true;
    record = { ...record, bets: [...record.bets, b], at: i === SET_SIZE - 1 ? SET_SIZE : i };
    return true;
  }

  /** A program's card (the bank's puzzles and a made or challenge program alike: only `program` is read). */
  function programCard(p: { program: Program }): HTMLElement {
    return el(
      'div',
      { class: 'card' },
      el('ol', { class: 'program' }, ...programSentences(p.program).map((s) => el('li', {}, ...jarWords(s)))),
      el('p', { class: 'note' }, CARD_NOTE),
      el(
        'details',
        { class: 'words' },
        el('summary', {}, WORDS_TITLE),
        el('dl', {}, ...WORD_RULES.flatMap(([word, rule]) => [el('dt', {}, word), el('dd', {}, rule)])),
      ),
    );
  }

  function jarValue(v: bigint): HTMLElement {
    const w = numberWords(v);
    if (w.text === w.label) return el('b', { class: 'jar-value' }, w.text);
    return el('b', { class: 'jar-value' }, el('span', { 'aria-hidden': 'true' }, w.text), el('span', { class: 'visually-hidden' }, w.label));
  }

  /** The table the game is played on: the jars, then the stake and the bet, or the run. */
  const table = (...inside: HTMLElement[]): HTMLElement => el('div', { class: 'table' }, ...inside);

  /** After the bet: the card with the jars under it, as the run left them, and the result beside both. */
  const settled = (p: { program: Program }, onTable: HTMLElement[], result: HTMLElement): HTMLElement[] => [el('div', { class: 'settled' }, programCard(p), table(...onTable)), result];

  /** The five places of today's set as counters: played, this one, still to come. The heading says it in words. */
  const places = (at: number): HTMLElement =>
    el('span', { class: 'places', 'aria-hidden': 'true' }, ...Array.from({ length: SET_SIZE }, (_, k) => el('span', { class: k < at ? 'place is-played' : k === at ? 'place is-now' : 'place' })));

  function jars(program: Program, pos: Position, label = 'The jars at the start'): HTMLElement {
    const size = sizeFor(program.start);
    return el(
      'ul',
      { class: 'jars', 'aria-label': label },
      ...pos.map((v, i) => el('li', { class: `jar jar-${JARS[i]}` }, jarPicture(v, size), el('span', { class: 'jar-label' }, `${JARS[i]} `, jarValue(v)))),
    );
  }

  /** "Show the first turn" (AC-9): the line that ran and the jars after turn 1, nothing later. */
  function firstTurn(p: { program: Program }): HTMLElement {
    const start = startOf(p.program);
    if (holdsBig(p.program.stop, start)) return el('p', { class: 'first-turn', role: 'status', tabindex: '-1' }, 'It has stopped before the first turn.');
    const s = step(p.program, start);
    const words = s.line < p.program.lines.length ? lineWords(p.program.lines[s.line], s.line + 1) : otherwiseWords(p.program);
    return el(
      'div',
      { class: 'first-turn', role: 'status', tabindex: '-1' },
      el('p', {}, firstTurnWords(s.line, p.program.lines.length), ' ', el('span', { class: 'first-line' }, words)),
      jars(p.program, s.next, 'The jars after turn 1'),
    );
  }

  function resultBlock(i: number, withNext: boolean): HTMLElement {
    const p = set[i];
    const bet = record.bets[i];
    const v = verdictOf(p);
    const box = el(
      'section',
      { class: `result ${bet.correct ? 'is-right' : 'is-wrong'}`, 'aria-labelledby': `result-${i}` },
      el('h3', { id: `result-${i}`, class: 'result-heading', tabindex: '-1' }, bet.correct ? MSG.right : MSG.wrong),
      el('p', { class: 'chips-won' }, chipsWords(bet.chipsDelta, bet.correct && bet.bonusCorrect ? BONUS_CHIPS : 0)),
    );
    const bonus = bonusResultWords(bet.bonus ? BONUS_WORDS[bet.bonus] : null, bet.bonusCorrect, bet.correct);
    if (bonus) box.append(el('p', { class: 'bonus-result' }, bonus));
    box.append(el('div', { class: 'proof' }, ...proofSentences(p.program, v).map((s) => el('p', {}, s))), crowdLine(p, bet.side));
    box.append(...checkBlock(p, v, todayKey(i), `check-${i}`), sendBlock(p.id));
    if (withNext) box.append(el('button', { type: 'button', class: 'next', onclick: next }, MSG.next));
    return box;
  }

  function stakeAndSides(i: number, balance: number): HTMLElement[] {
    if (checkingRecord) return [el('p', { class: 'checking-record', role: 'status' }, MSG.checkingRecord), firstTurnBlock(set[i], todayKey(i))];
    const allowed = allowedStakes(balance);
    if (!allowed.includes(stake as never)) stake = allowed[0];
    return [
      el(
        'fieldset',
        { class: 'stake' },
        el('legend', {}, MSG.stake),
        ...STAKES.map((s) =>
          el(
            'label',
            { class: 'stake-option' },
            el('input', { type: 'radio', name: 'stake', value: String(s), checked: s === stake, disabled: !allowed.includes(s), onchange: () => (stake = s) }),
            ` ${s}`,
          ),
        ),
      ),
      el(
        'div',
        { class: 'sides' },
        el('button', { type: 'button', class: 'side', 'data-side': 'stops', onclick: () => place('stops') }, MSG.stops),
        el('button', { type: 'button', class: 'side', 'data-side': 'forever', onclick: () => place('forever') }, MSG.never),
      ),
      firstTurnBlock(set[i], todayKey(i)),
    ];
  }

  /** "Show the first turn", or the first turn once asked for (AC-9). */
  function firstTurnBlock(p: { program: Program }, key: string): HTMLElement {
    return firstTurnOf === key
      ? firstTurn(p)
      : el('button', { type: 'button', class: 'first-turn-button', onclick: () => ((firstTurnOf = key), (focusAfter = 'firstTurn'), draw()) }, MSG.firstTurn);
  }

  /** "Check it yourself" and, when open, its panel (AC-12), for a verdict that has turns to check. */
  function checkBlock(p: { program: Program }, v: Verdict, key: string, idPrefix: string): HTMLElement[] {
    if (lastCheckTurn(v) === null) return [];
    const open = checkOf === key;
    const toggle = el('button', { type: 'button', class: 'check-toggle', 'aria-expanded': open ? 'true' : 'false', onclick: () => toggleCheck(key) }, MSG.check);
    return open ? [toggle, checkPanel(p.program, v, idPrefix)] : [toggle];
  }

  function bonusStep(bet: Bet): HTMLElement {
    return el(
      'section',
      { class: 'bonus', 'aria-labelledby': 'bonus-heading' },
      el('h3', { id: 'bonus-heading', tabindex: '-1' }, lockedWords(bet.side, bet.stake)),
      el('p', { class: 'bonus-question' }, MSG.bonusQuestion),
      el(
        'div',
        { class: 'bonus-options' },
        ...bonusesFor(bet.side).map((b) => el('button', { type: 'button', class: 'bonus-option', 'data-bonus': b, onclick: () => settle(b) }, BONUS_WORDS[b])),
        el('button', { type: 'button', class: 'just-run', onclick: () => settle(null) }, MSG.justRun),
      ),
    );
  }

  /**
   * A bet another tab holds open at its bonus step (R1b.1-3, R1b.1-4): locked, with no verdict (the bonus is still a
   * guess there), and "Just run it", which settles it here as a reload would and gives this tab a way on.
   */
  function otherOpenStep(bet: Bet): HTMLElement {
    return el(
      'section',
      { class: 'bonus other-open', 'aria-labelledby': 'other-open-heading' },
      el('h3', { id: 'other-open-heading', tabindex: '-1' }, lockedWords(bet.side, bet.stake)),
      el('p', { class: 'other-open-line' }, MSG.openElsewhere),
      el('button', { type: 'button', class: 'just-run', onclick: settleOther }, MSG.justRun),
    );
  }

  function runPanel(bet: Bet): HTMLElement {
    return el(
      'section',
      { class: 'run', 'aria-labelledby': 'run-heading' },
      el('h3', { id: 'run-heading', class: 'locked', tabindex: '-1' }, lockedWords(bet.side, bet.stake)),
      el('p', { class: 'run-turn' }, runTurnWords(0)),
      el('p', { class: 'run-line' }),
      el('button', { type: 'button', class: 'skip', onclick: () => player?.skip() }, MSG.skip),
    );
  }

  function playScreen(i: number): HTMLElement {
    const p = set[i];
    const r = replay(record.bets);
    const balance = r.before[i];
    const bet = record.bets[i];
    // An open bet is this tab's own bonus step, or another tab's (shown locked, without its verdict: R1b.1-3).
    const showsResult = bet && !bet.open && !(phase === 'run' && i === record.bets.length - 1);
    const section = el(
      'section',
      { class: 'play', 'aria-labelledby': 'program-heading' },
      el(
        'div',
        { class: 'status' },
        el('h2', { id: 'program-heading', tabindex: '-1' }, `Program ${placeWords(i + 1, SET_SIZE)}`),
        places(i),
        el('p', { class: 'chips' }, `${MSG.chips}: `, el('strong', { class: 'balance' }, String(showsResult ? r.afterEach[i] : balance))),
      ),
    );
    if (noticeOn === i && bet) section.append(el('p', { class: 'notice', role: 'status' }, MSG.otherTab));
    if (!bet && r.loaned[i]) section.append(el('p', { class: 'loan', role: 'status' }, MSG.loan));
    const onTable = jarsBeside(p, todayKey(i), Boolean(showsResult), phase === 'run');
    if (showsResult) section.append(...settled(p, onTable, resultBlock(i, i < SET_SIZE - 1)));
    else {
      if (!bet) onTable.push(...stakeAndSides(i, balance));
      else onTable.push(!bet.open ? runPanel(bet) : phase === 'bonus' ? bonusStep(bet) : otherOpenStep(bet));
      section.append(programCard(p), table(...onTable));
    }
    return section;
  }

  /**
   * The jars under a program card: the run's last frame beside its result (D-22), with the line that says a run of a
   * program that never stops was cut short (Manager's m1b observation 2); else the start (or "The jars" in a run).
   */
  function jarsBeside(p: Puzzle, key: string, showsResult: boolean, running: boolean): HTMLElement[] {
    const after = showsResult ? ranTo.get(key) : undefined;
    if (!after) return [jars(p.program, startOf(p.program), running ? 'The jars' : 'The jars at the start')];
    const kind = verdictOf(p).kind;
    return kind === 'grows' || kind === 'trapped' ? [jars(p.program, after.pos, 'The jars after the run'), el('p', { class: 'run-end' }, cutShortWords(after.turn))] : [jars(p.program, after.pos, 'The jars after the run')];
  }

  function dayCard(): HTMLElement {
    const r = replay(record.bets);
    const right = record.bets.filter((b) => b.correct).length;
    return el(
      'section',
      { class: 'day-card', 'aria-labelledby': 'day-heading' },
      el('h2', { id: 'day-heading', tabindex: '-1' }, MSG.dayTitle),
      el('p', { class: 'day-chips' }, `${MSG.chips}: `, el('strong', {}, String(r.after))),
      el('p', { class: 'day-number' }, setWords(record.day)),
      el('p', { class: 'day-right' }, rightWords(right, SET_SIZE)),
      el('p', { class: 'marks', role: 'img', 'aria-label': record.bets.map((b) => (b.correct ? 'right' : 'wrong')).join(', ') }, ...record.bets.map((b) => el('span', { class: b.correct ? 'mark is-right' : 'mark' }, b.correct ? '\u25A0' : '\u25A1'))),
      shareBlock(r.after),
      el('p', { class: 'day-more' }, el('a', { href: '#/more', class: 'button-link' }, MSG.more), ' ', el('a', { href: '#/nobody', class: 'button-link' }, MSG.nobody)),
      el(
        'ol',
        { class: 'day-lines' },
        ...record.bets.map((b, i) =>
          el(
            'li',
            {},
            el(
              'button',
              { type: 'button', class: 'reopen', onclick: () => reopen(i) },
              `Program ${i + 1}: you said "${b.side === 'stops' ? MSG.stops : MSG.never}", ${b.correct ? 'right' : 'wrong'}, ${b.chipsDelta >= 0 ? '+' : ''}${b.chipsDelta}`,
            ),
          ),
        ),
      ),
      newPrograms(),
    );
  }

  /**
   * "Share my score" (AC-26): the share sheet where the browser has one, else the clipboard, with "Copied". A sheet
   * closed by the player is the end of it; a sheet that fails falls back to the clipboard; a clipboard that fails
   * shows the three lines to copy by hand.
   */
  function shareBlock(chips: number): HTMLElement {
    const text = shareText(record.day, record.bets.map((b) => b.correct), chips);
    return shareButton('share', MSG.share, { text }, text, MSG.copyFailed);
  }

  /** "Send this program to a friend" (AC-31): the link `#/p/<id>`, shared or copied as "Share my score" is. */
  function sendBlock(id: number): HTMLElement {
    const url = `${APP_URL}/#/p/${id}`;
    return shareButton('send', MSG.send, { url }, url, MSG.linkCopyFailed);
  }

  /**
   * A button that gives `data` to the share sheet, or `copy` to the clipboard with "Copied"; when that fails, the
   * sentence `failed` and `copy` to copy by hand (classes `<kind>`, `<kind>-button`, `<kind>-status`, `<kind>-text`,
   * so a result's send and the day card's share stay apart).
   */
  function shareButton(kind: string, label: string, data: { text?: string; url?: string }, copy: string, failed: string): HTMLElement {
    const status = el('p', { class: `${kind}-status`, role: 'status' });
    const box = el('div', { class: kind }, el('button', { type: 'button', class: `${kind}-button`, onclick: () => void share() }, label), status);
    async function share() {
      status.textContent = '';
      box.querySelector(`.${kind}-text`)?.remove();
      if (nav.share && (!nav.canShare || nav.canShare(data))) {
        try {
          await nav.share(data);
          return;
        } catch (e) {
          if ((e as { name?: string })?.name === 'AbortError') return;
        }
      }
      try {
        if (!nav.clipboard) throw new Error('no clipboard');
        await nav.clipboard.writeText(copy);
        status.textContent = MSG.copied;
      } catch {
        status.textContent = failed;
        box.append(el('pre', { class: `${kind}-text` }, copy));
      }
    }
    return box;
  }

  /**
   * What comes after this set (AC-25): "New programs in H h M min" until 00:00 UTC, kept up to date each minute
   * without redrawing (the focus stays where it is), then "New programs are ready". A set begun before 00:00 UTC
   * stays this tab's set until that button or the next load.
   */
  function newPrograms(): HTMLElement {
    const ready = () => el('button', { type: 'button', class: 'new-day', onclick: newDay }, MSG.newReady);
    if (dayNumber(now()) > record.day) return ready();
    const line = el('p', { class: 'countdown' }, countdownWords(dayEnd(record.day) - now()));
    const tick = () => {
      const left = dayEnd(record.day) - now();
      if (left <= 0) {
        cancelCountdown = null;
        line.replaceWith(ready());
        return;
      }
      line.textContent = countdownWords(left);
      // The next change of the minutes shown, or 00:00 UTC.
      cancelCountdown = clock(tick, left - (Math.ceil(left / 60_000) - 1) * 60_000);
    };
    tick();
    return line;
  }

  /**
   * "New programs are ready": today's set. If another tab has begun it, this tab joins that record as it stands
   * (R2.1-1); else a fresh day, written.
   */
  function newDay() {
    openDay(dayNumber(now()), false);
    stopRun();
    stake = 10;
    reopened = null;
    shown = null;
    justFinished = false;
    noticeOn = null;
    placed.clear();
    firstTurnOf = null;
    checkOf = null;
    linkNotice = null;
    // Today's keys are places in the set: the new set's programs have run nowhere yet.
    for (const k of [...ranTo.keys()]) if (k.startsWith('t')) ranTo.delete(k);
    focusAfter = record.at < SET_SIZE ? 'program' : 'day';
    draw();
  }

  /**
   * The programs already played (AC-30): "More programs" and shared-link bets, and the guest's daily bets of past
   * days, which the past results keep (R3.1-1).
   */
  const playedIds = () => new Set([...more.played.map((b) => b.id), ...dailyBets(store, owner).keys(), ...savedRows.map((r) => r.puzzle_id)]);

  /**
   * This browser's bet on a program outside today's set: a "More programs" or shared-link bet, else the latest daily
   * bet on it in a past day's set (with that day), else none.
   */
  function betOn(id: number): (MoreBet & { day?: number }) | undefined {
    const m = more.played.find((b) => b.id === id);
    if (m) return m;
    const d = dailyBets(store, owner).get(id);
    if (d && d.day !== record.day) return { id, side: d.side, correct: d.correct, at: d.at, day: d.day };
    // A bet the signed-in person made on another device (AC-40): a "more" row first, else the latest past day's.
    const today = dayDate(record.day);
    const rows = savedRows.filter((r) => r.puzzle_id === id && !(r.mode === 'daily' && r.day === today));
    const row = rows.find((r) => r.mode === 'more') ?? rows.filter((r) => r.mode === 'daily').sort((a, b) => (a.day < b.day ? 1 : -1))[0];
    if (!row) return undefined;
    const bet = { id, side: row.side, correct: row.correct, at: row.created_at ?? row.day };
    return row.mode === 'more' ? bet : { ...bet, day: dayOfDate(row.day) };
  }

  /** The next program "More programs" offers (AC-30): not one of today's five, not already played, in moreOrder's order. */
  function nextMore(): Puzzle | undefined {
    const n = dayNumber(now());
    const today = new Set([...record.ids, ...todaysFive(bank, n).map((p) => p.id)]);
    const played = playedIds();
    return moreOrder(bank, n).find((p) => !today.has(p.id) && !played.has(p.id));
  }

  /** `#/more` (AC-30): one program at a time, no chips and no bonus, and the streak of right calls. */
  function moreScreen(): HTMLElement {
    const section = el(
      'section',
      { class: 'play more', 'aria-labelledby': 'program-heading' },
      el('div', { class: 'status' }, el('h2', { id: 'program-heading', tabindex: '-1' }, MSG.more), el('p', { class: 'streak' }, streakWords(streakOf(more)))),
    );
    const p = moreShown !== null ? bank.find((b) => b.id === moreShown) : nextMore();
    moreOffered = moreShown === null && p ? p.id : null;
    if (p && moreElsewhere === p.id) section.append(el('p', { class: 'notice', role: 'status' }, MSG.otherTab));
    if (!p) {
      section.append(el('p', { class: 'more-done' }, MSG.moreDone), el('a', { href: '#/', class: 'button-link' }, MSG.toToday));
      return section;
    }
    section.append(...oneProgram(p, true));
    return section;
  }

  /**
   * `#/p/<id>` (AC-31): one program sent by a friend, with the two buttons and no chips; its result if this browser
   * has bet it. (A link to one of today's five opens Today instead: `applyRoute`.) An unknown id: "No such program."
   */
  function linkScreen(raw: string): HTMLElement {
    const id = /^\d+$/.test(raw) ? Number(raw) : NaN;
    const p = bank.find((b) => b.id === id);
    if (!p)
      return el(
        'section',
        { class: 'play missing', 'aria-labelledby': 'program-heading' },
        el('h2', { id: 'program-heading', tabindex: '-1' }, MSG.noSuch),
        el('a', { href: '#/', class: 'button-link' }, MSG.toToday),
      );
    return el(
      'section',
      { class: 'play shared', 'aria-labelledby': 'program-heading' },
      el('div', { class: 'status' }, el('h2', { id: 'program-heading', tabindex: '-1' }, `Program ${p.id}`), el('p', { class: 'streak' }, streakWords(streakOf(more)))),
      ...oneProgram(p, false),
    );
  }

  /** A program with no chips: the card, the jars, then the sides and "Show the first turn", its run, or its result. */
  function oneProgram(p: Puzzle, inMore: boolean): HTMLElement[] {
    const bet = betOn(p.id);
    const running = moreRunning === p.id;
    const out: HTMLElement[] = [...jarsBeside(p, moreKey(p.id), Boolean(bet) && !running, running)];
    if (bet && !running) return settled(p, out, moreResult(p, bet, inMore));
    if (bet) out.push(moreRunPanel(bet.side));
    // A stored sign-in still being read: no bet yet, or it would be the guest's (R5.1-4).
    else if (holding) out.push(el('p', { class: 'checking-record', role: 'status' }, MSG.checkingRecord), firstTurnBlock(p, moreKey(p.id)));
    else
      out.push(
        el(
          'div',
          { class: 'sides' },
          el('button', { type: 'button', class: 'side', 'data-side': 'stops', onclick: () => betMore(p, 'stops') }, MSG.stops),
          el('button', { type: 'button', class: 'side', 'data-side': 'forever', onclick: () => betMore(p, 'forever') }, MSG.never),
        ),
        firstTurnBlock(p, moreKey(p.id)),
      );
    return [programCard(p), table(...out)];
  }

  function moreRunPanel(side: Side): HTMLElement {
    return el(
      'section',
      { class: 'run', 'aria-labelledby': 'run-heading' },
      el('h3', { id: 'run-heading', class: 'locked', tabindex: '-1' }, saidWords(side)),
      el('p', { class: 'run-turn' }, runTurnWords(0)),
      el('p', { class: 'run-line' }),
      el('button', { type: 'button', class: 'skip', onclick: () => player?.skip() }, MSG.skip),
    );
  }

  function moreResult(p: Puzzle, bet: MoreBet & { day?: number }, inMore: boolean): HTMLElement {
    const v = verdictOf(p);
    const box = el(
      'section',
      { class: `result ${bet.correct ? 'is-right' : 'is-wrong'}`, 'aria-labelledby': `result-m${p.id}` },
      el('h3', { id: `result-m${p.id}`, class: 'result-heading', tabindex: '-1' }, bet.correct ? MSG.right : MSG.wrong),
      ...(bet.day === undefined ? [] : [el('p', { class: 'past-set' }, pastSetWords(bet.day))]),
      el('div', { class: 'proof' }, ...proofSentences(p.program, v).map((s) => el('p', {}, s))),
      crowdLine(p, bet.side),
      ...checkBlock(p, v, moreKey(p.id), `check-m${p.id}`),
      sendBlock(p.id),
    );
    if (inMore) box.append(el('button', { type: 'button', class: 'next', onclick: nextMoreProgram }, MSG.next));
    else box.append(el('p', { class: 'day-more' }, el('a', { href: '#/more', class: 'button-link' }, MSG.more), ' ', el('a', { href: '#/', class: 'button-link' }, MSG.toToday)));
    return box;
  }

  /**
   * A bet with no chips (AC-30, AC-31): settled at the side tap (there is no bonus step), stored with the others, and
   * counted in the crowd (the mark first, D-30). The stored record is read again first: a program another tab has
   * already bet shows that result, with no second bet.
   */
  function betMore(p: Puzzle, side: Side) {
    more = readMore(store, owner);
    const v = verdictOf(p);
    const again = betOn(p.id) !== undefined;
    if (!again) {
      const correct = side === 'stops' ? v.kind === 'stops' : neverStops(v);
      const bet: MoreBet = { id: p.id, side, correct, at: new Date(now()).toISOString() };
      more = { ...more, played: [...more.played, bet] };
      countSettled(p.id, side);
      writeMore(store, more);
      saveRow(rowOfMore(bet));
      trackBet(p, side, correct);
    }
    if (route.name === 'more') moreShown = p.id;
    firstTurnOf = null;
    if (again || reducedMotion()) {
      if (!again) sayRunEnd(v);
      focusAfter = 'result';
      draw();
      return;
    }
    moreRunning = p.id;
    focusAfter = 'run';
    draw();
    let lastFrame: { turn: number; pos: Position } | null = null;
    player = playRun(
      p.program,
      v,
      schedule,
      (turn, pos, line) => {
        main.querySelector('.run-turn')!.textContent = runTurnWords(turn);
        main.querySelector('.run-line')!.textContent = ranWords(line, p.program.lines.length);
        main.querySelector('.jars')!.replaceWith(jars(p.program, pos, 'The jars'));
        lastFrame = { turn, pos };
      },
      () => {
        if (lastFrame) ranTo.set(moreKey(p.id), lastFrame);
        player = null;
        moreRunning = null;
        sayRunEnd(v);
        focusAfter = 'result';
        draw();
      },
    );
  }

  function nextMoreProgram() {
    hush();
    moreShown = null;
    moreElsewhere = null;
    checkOf = null;
    firstTurnOf = null;
    focusAfter = 'program';
    draw();
  }

  /** "Make your own" (AC-34, AC-35): the program being built, and where its judging stands. */
  let draft: Program = EXAMPLE;
  let making: { state: 'idle' } | { state: 'checking'; job: Judging } | { state: 'started' } | { state: 'judged'; judged: Judged } = { state: 'idle' };
  /** The control to focus after the next draw of "Make your own" (its id). */
  let makeFocus: string | null = null;

  /** True when the stop rule already holds at the start: no turn is ever taken (AC-35). */
  const stoppedAtStart = (p: Program) => holdsBig(p.stop, startOf(p));

  function makeChange(next: Program, focus: string) {
    if (making.state === 'checking') making.job.cancel();
    draft = next;
    making = { state: 'idle' };
    makeFocus = focus;
    draw();
  }

  function askReferee() {
    if (stoppedAtStart(draft)) {
      making = { state: 'started' };
      makeFocus = 'mk-said';
      draw();
      return;
    }
    const job = judgeNow(draft);
    making = { state: 'checking', job };
    makeFocus = 'mk-cancel';
    draw();
    void job.result.then((judged) => {
      if (making.state !== 'checking' || making.job !== job || judged.kind === 'cancelled') return;
      making = { state: 'judged', judged };
      if (route.name !== 'make') return;
      makeFocus = 'mk-said';
      draw();
    });
  }

  function cancelReferee() {
    if (making.state === 'checking') making.job.cancel();
    making = { state: 'idle' };
    makeFocus = 'mk-ask';
    draw();
  }

  /** A verdict the referee proved: one a challenge can be made of. */
  const proven = (j: Judged | null): Verdict | null => (j?.kind === 'verdict' && j.verdict.kind !== 'unknown' ? j.verdict : null);

  /** What the referee said of the program being built. */
  function refereeBlock(): HTMLElement {
    const box = el('div', { class: 'mk-referee' });
    if (making.state === 'idle') box.append(el('button', { type: 'button', id: 'mk-ask', class: 'mk-ask', onclick: askReferee }, MSG.askReferee));
    else if (making.state === 'checking')
      box.append(el('p', { class: 'checking', role: 'status' }, MSG.checking), el('button', { type: 'button', id: 'mk-cancel', onclick: cancelReferee }, MSG.cancel));
    else if (making.state === 'started') box.append(el('p', { id: 'mk-said', class: 'mk-problem', role: 'alert', tabindex: '-1' }, MSG.stoppedAtStart));
    else {
      const v = proven(making.judged);
      if (!v) box.append(el('p', { id: 'mk-said', class: 'mk-problem', role: 'alert', tabindex: '-1' }, MSG.cannotChallenge));
      else {
        const url = `${APP_URL}/#/c/${encodeProgram(draft)}`;
        box.append(
          el('h3', { id: 'mk-said', class: 'mk-verdict', tabindex: '-1' }, v.kind === 'stops' ? MSG.refereeStops : MSG.refereeNever),
          el('div', { class: 'proof' }, ...proofSentences(draft, v).map((t) => el('p', {}, t))),
          copyButton(url),
        );
      }
    }
    return box;
  }

  /** "Copy the challenge link" (AC-36): to the clipboard, with "Copied"; else the link to copy by hand. */
  function copyButton(url: string): HTMLElement {
    const status = el('p', { class: 'challenge-status', role: 'status' });
    const box = el(
      'div',
      { class: 'challenge' },
      el('button', { type: 'button', class: 'challenge-button', onclick: () => void copy() }, MSG.copyChallenge),
      status,
    );
    async function copy() {
      track('challenge_made');
      status.textContent = '';
      box.querySelector('.challenge-text')?.remove();
      try {
        if (!nav.clipboard) throw new Error('no clipboard');
        await nav.clipboard.writeText(url);
        status.textContent = MSG.copied;
      } catch {
        status.textContent = MSG.linkCopyFailed;
        box.append(el('pre', { class: 'challenge-text' }, url));
      }
    }
    return box;
  }

  /** `#/make` (AC-34): the form, the program card beside it (the game's renderer), and the referee. */
  function makeScreen(): HTMLElement {
    return el(
      'section',
      { class: 'make', 'aria-labelledby': 'make-heading' },
      el('h2', { id: 'make-heading', tabindex: '-1' }, MSG.make),
      el('p', { class: 'mk-intro' }, MSG.makeIntro),
      // The card first, kept in view while the lists change, with "Ask the referee" under it; then the lists. On a
      // wide screen the card and the referee are beside the lists (acceptance/m4.md, the owner's profile; D-69).
      el('div', { class: 'mk-layout' }, el('div', { class: 'mk-card' }, programCard({ program: draft })), refereeBlock(), makeForm(draft, makeChange)),
    );
  }

  /** A friend's challenge (AC-37): the program from the link, judged here in the worker; its bet is stored nowhere. */
  let challenge: { code: string; program: Program | null; job: Judging | null; judged: Judged | null; side: Side | null; running: boolean } | null = null;

  function openChallenge(code: string) {
    closeChallenge();
    const program = decodeProgram(code);
    // A program stopped at the start is never made (AC-35), so its link was not made here either: broken, not run.
    const ok = program && !stoppedAtStart(program) ? program : null;
    challenge = { code, program: ok, job: null, judged: null, side: null, running: false };
    firstTurnOf = checkOf = null;
    ranTo.delete('c');
    if (!ok) return;
    const job = judgeNow(ok);
    const mine = challenge;
    mine.job = job;
    void job.result.then((judged) => {
      if (challenge !== mine || judged.kind === 'cancelled') return;
      mine.job = null;
      mine.judged = judged;
      if (mine.side && proven(judged)) return runChallenge();
      if (route.name !== 'c') return;
      if (mine.side) {
        focusAfter = 'result';
        draw();
        // Before a bet the player may have moved the focus (to a side, or the first turn): it stays there (R4.1-2).
      } else drawKeepingFocus();
    });
  }

  /**
   * Draws the screen again with the focus on the new copy of the control that had it, found by its id, or by its tag,
   * class and text: a redraw the player did not ask for never drops the focus to the page (R4.1-2, AC-48). When that
   * control is gone, or the screen now offers another program (a "Stops" there would bet a program the player has not
   * read), the focus goes to the screen's heading instead (R6.1-3, D-80). A focus outside the screen stays where it is.
   */
  function drawKeepingFocus() {
    const had = document.activeElement;
    const was = had instanceof HTMLElement && main.contains(had) ? { id: had.id, tag: had.tagName, cls: had.className, text: had.textContent } : null;
    const offered = offeredNow();
    draw();
    if (!was) return;
    const same = offeredNow() === offered ? [...main.querySelectorAll<HTMLElement>(was.tag)].find((e) => (was.id ? e.id === was.id : e.className === was.cls && e.textContent === was.text)) : undefined;
    (same ?? main.querySelector<HTMLElement>('h2'))?.focus();
  }

  /** What the screen offers: its heading and the program it shows. */
  const offeredNow = () => `${main.querySelector('h2')?.textContent ?? ''}\n${main.querySelector('.program')?.textContent ?? ''}`;

  function closeChallenge() {
    challenge?.job?.cancel();
    challenge = null;
  }

  function betChallenge(side: Side) {
    const ch = challenge;
    if (!ch?.program || ch.side) return;
    ch.side = side;
    firstTurnOf = null;
    if (proven(ch.judged)) return runChallenge();
    focusAfter = 'run';
    draw();
  }

  function runChallenge() {
    const ch = challenge!;
    const p = ch.program!;
    const v = proven(ch.judged)!;
    if (reducedMotion()) {
      sayRunEnd(v);
      focusAfter = 'result';
      draw();
      return;
    }
    ch.running = true;
    focusAfter = 'run';
    draw();
    let lastFrame: { turn: number; pos: Position } | null = null;
    player = playRun(
      p,
      v,
      schedule,
      (turn, pos, line) => {
        main.querySelector('.run-turn')!.textContent = runTurnWords(turn);
        main.querySelector('.run-line')!.textContent = ranWords(line, p.lines.length);
        main.querySelector('.jars')!.replaceWith(jars(p, pos, 'The jars'));
        lastFrame = { turn, pos };
      },
      () => {
        if (lastFrame) ranTo.set('c', lastFrame);
        player = null;
        ch.running = false;
        sayRunEnd(v);
        focusAfter = 'result';
        draw();
      },
    );
  }

  /** `#/c/<code>`: "A friend bets you cannot call this one.", the program, the two buttons; then the run and the proof. */
  function challengeScreen(): HTMLElement {
    const ch = challenge!;
    const p = ch.program;
    if (!p)
      return el(
        'section',
        { class: 'play missing', 'aria-labelledby': 'program-heading' },
        el('h2', { id: 'program-heading', tabindex: '-1' }, MSG.brokenChallenge),
        el('a', { href: '#/', class: 'button-link' }, MSG.toToday),
      );
    const v = proven(ch.judged);
    const section = el('section', { class: 'play challenge-play', 'aria-labelledby': 'program-heading' }, el('div', { class: 'status' }, el('h2', { id: 'program-heading', tabindex: '-1' }, MSG.friendBets)));
    const frame = !ch.running && v ? ranTo.get('c') : undefined;
    const shown: HTMLElement[] = [frame ? jars(p, frame.pos, 'The jars after the run') : jars(p, startOf(p), ch.running ? 'The jars' : 'The jars at the start')];
    if (frame && (v!.kind === 'grows' || v!.kind === 'trapped')) shown.push(el('p', { class: 'run-end' }, cutShortWords(frame.turn)));
    if (v && ch.side && !ch.running) {
      const right = ch.side === 'stops' ? v.kind === 'stops' : neverStops(v);
      section.append(
        ...settled(
          { program: p },
          shown,
          el(
            'section',
            { class: `result ${right ? 'is-right' : 'is-wrong'}`, 'aria-labelledby': 'result-c' },
            el('h3', { id: 'result-c', class: 'result-heading', tabindex: '-1' }, right ? MSG.right : MSG.wrong),
            el('div', { class: 'proof' }, ...proofSentences(p, v).map((t) => el('p', {}, t))),
            ...checkBlock({ program: p }, v, 'c', 'check-c'),
            el('p', { class: 'day-more' }, el('a', { href: '#/make', class: 'button-link' }, MSG.makeOwn)),
          ),
        ),
      );
      return section;
    }
    const onTable = table(...shown);
    section.append(programCard({ program: p }), onTable);
    if (ch.judged && !v) {
      onTable.append(el('p', { class: 'mk-problem', role: 'alert', tabindex: '-1', id: 'result-c' }, MSG.cannotProve), el('a', { href: '#/make', class: 'button-link' }, MSG.makeOwn));
      return section;
    }
    if (!ch.side) {
      if (!ch.judged) onTable.append(el('p', { class: 'checking', role: 'status' }, MSG.checking));
      onTable.append(
        el(
          'div',
          { class: 'sides' },
          el('button', { type: 'button', class: 'side', 'data-side': 'stops', onclick: () => betChallenge('stops') }, MSG.stops),
          el('button', { type: 'button', class: 'side', 'data-side': 'forever', onclick: () => betChallenge('forever') }, MSG.never),
        ),
        firstTurnBlock({ program: p }, 'c'),
      );
      return section;
    }
    const run = moreRunPanel(ch.side);
    if (!v) {
      run.querySelector('.run-turn')!.replaceWith(el('p', { class: 'checking', role: 'status' }, MSG.checking));
      run.querySelector('.run-line')?.remove();
      run.querySelector('.skip')?.remove();
    }
    onTable.append(run);
    return section;
  }

  /**
   * Takes a route. A shared link to one of today's five opens today's set where the player is, with "This one is
   * number K of today's five." (the set is played in order, AC-31), and the address becomes `#/`.
   */
  function applyRoute(r: Route) {
    linkNotice = null;
    if (r.name === 'p' && /^\d+$/.test(r.id)) {
      const k = record.ids.indexOf(Number(r.id));
      if (k >= 0) {
        linkNotice = k + 1;
        r = { name: 'today' };
        history.replaceState(null, '', '#/');
      }
    }
    if (r.name === 'c' && challenge?.code !== r.code) openChallenge(r.code);
    if (r.name === 'stats' || r.name === 'admin') records.enter(r.name);
    if (r.name !== 'c') closeChallenge();
    route = r;
    document.title = titleOf(r);
    root.querySelectorAll<HTMLAnchorElement>('.menu a').forEach((a) => {
      const here = (a.getAttribute('href') === '#/' && r.name === 'today') || a.getAttribute('href') === `#/${r.name}`;
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function reviewScreen(i: number): HTMLElement {
    const p = set[i];
    return el(
      'section',
      { class: 'play review', 'aria-labelledby': 'program-heading' },
      el('div', { class: 'status' }, el('h2', { id: 'program-heading', tabindex: '-1' }, `Program ${placeWords(i + 1, SET_SIZE)}`)),
      ...settled(p, [jars(p.program, startOf(p.program))], resultBlock(i, false)),
      el('button', { type: 'button', class: 'back', onclick: () => reopen(null) }, MSG.backToDay),
    );
  }

  function draw() {
    if (stopped) return;
    // A bonus step whose bet was settled elsewhere (another tab, or its reload) has nothing left to ask.
    // So is one whose open bet is not this tab's own: a tab that wakes to another tab's open bet on a later program
    // shows it locked (D-26), never as its own bonus step (R1b.2-1).
    const at = Math.min(record.at, record.bets.length - 1);
    const current = record.bets[at];
    if (phase === 'bonus' && (!current?.open || placed.get(at) !== betKey(current))) phase = null;
    cancelCountdown?.();
    cancelCountdown = null;
    try {
      clear(main);
      if (route.name === 'why') main.append(whyScreen());
      else if (route.name === 'nobody') main.append(nobodyScreen());
      else if (route.name === 'make') main.append(makeScreen());
      else if (route.name === 'c') main.append(challengeScreen());
      else if (route.name === 'stats') main.append(records.stats());
      else if (route.name === 'privacy') main.append(privacyScreen());
      else if (route.name === 'about') main.append(aboutScreen());
      else if (route.name === 'admin') main.append(records.admin());
      else {
        main.append(introLine());
        if (route.name === 'more') main.append(moreScreen());
        else if (route.name === 'p') main.append(linkScreen(route.id));
        else drawToday();
      }
    } catch {
      // Nothing the page draws is left half drawn: the read error instead of an empty page.
      showError();
      return;
    }
    const target = {
      program: '#program-heading',
      // Following another tab can land on its open bet instead of a result.
      result: '.result-heading, #other-open-heading, #result-c',
      day: '#day-heading',
      bonus: '#bonus-heading',
      run: '#run-heading',
      // The box replaces the pressed button: the focus goes into it, not to the page (R1b.1-2).
      firstTurn: '.first-turn',
      // Another route: its heading.
      screen: 'h2',
    } as const;
    const el_ = makeFocus ? main.querySelector<HTMLElement>(`#${makeFocus}`) : focusAfter ? main.querySelector<HTMLElement>(target[focusAfter]) : null;
    focusAfter = null;
    makeFocus = null;
    el_?.focus();
  }

  /** Today: the program the player is on, a result reopened from the day card, or the day card. */
  function drawToday() {
    if (linkNotice !== null && reopened === null) main.append(el('p', { class: 'notice link-notice', role: 'status' }, inTodayWords(linkNotice)));
    if (reopened !== null) main.append(reviewScreen(reopened));
    else if (shown !== null) main.append(playScreen(shown));
    else if (record.at < SET_SIZE) main.append(playScreen(record.at));
    else {
      // Right after the fifth bet its run and result stay above the day card, which waits for the run.
      if (justFinished || phase === 'run') main.append(playScreen(SET_SIZE - 1));
      if (phase !== 'run') main.append(dayCard());
    }
  }

  function stopRun() {
    player?.cancel();
    player = null;
    if (phase === 'run') phase = null;
    moreRunning = null;
  }

  function place(side: Side) {
    const i = record.at;
    if (record.bets.length !== i || i >= SET_SIZE) return;
    if (adopt('write')) {
      // Another tab has bet this program already: show its result, and take no second bet on it.
      noticeOn = i;
      if (record.at > i && i < SET_SIZE - 1) shown = i;
      else justFinished = record.at === SET_SIZE && i === SET_SIZE - 1;
      focusAfter = 'result';
      draw();
      return;
    }
    if (gone()) return;
    if (takeKept()) {
      // The program was bet before the sign-in and joined the account at "Yes": show that bet, take no second one.
      save();
      focusAfter = 'result';
      draw();
      return;
    }
    const balance = replay(record.bets).before[i];
    const s = allowedStakes(balance).includes(stake as never) ? stake : 10;
    const v = verdictOf(set[i]);
    const correct = side === 'stops' ? v.kind === 'stops' : neverStops(v);
    // The side and the stake are locked now, and stored at once (open until the bonus is chosen or skipped).
    const bet: Bet = { id: set[i].id, side, stake: s, correct, bonus: null, bonusCorrect: null, chipsDelta: chipsDelta({ stake: s, correct }), at: new Date(now()).toISOString(), open: true };
    record = { ...record, bets: [...record.bets, bet], at: i };
    placed.set(i, betKey(bet));
    save();
    phase = 'bonus';
    firstTurnOf = null;
    focusAfter = 'bonus';
    draw();
  }

  /** The bonus guess, or "Just run it" (null): the bet is settled and stored with its result (AC-8, AC-40). */
  function settle(bonus: Bonus | null) {
    const i = record.bets.length - 1;
    const bet = record.bets[i];
    if (phase !== 'bonus' || !bet?.open) return;
    if (adopt('write')) {
      // Another tab settled this bet (or moved the day on): show the stored result, and write nothing.
      noticeOn = i;
      phase = null;
      if (record.at > i && i < SET_SIZE - 1) shown = i;
      justFinished = record.at === SET_SIZE && i === SET_SIZE - 1;
      focusAfter = 'result';
      draw();
      return;
    }
    if (gone()) return;
    const v = verdictOf(set[i]);
    const bonusCorrect = bonus === null ? null : bonus === rightBonus(v);
    const settled: Bet = { ...bet, bonus, bonusCorrect, chipsDelta: chipsDelta({ stake: bet.stake, correct: bet.correct, bonusCorrect }) };
    delete settled.open;
    // The fifth settled bet ends the set: the day card follows its result.
    justFinished = i === SET_SIZE - 1;
    record = { ...record, bets: [...record.bets.slice(0, -1), settled], at: justFinished ? SET_SIZE : i };
    countSettled(settled.id, settled.side);
    save();
    saveRow(rowOfDaily(settled, record.day));
    trackBet(set[i], settled.side, settled.correct);
    if (justFinished) track('day_done', { chips: replay(record.bets).after });
    if (reducedMotion()) {
      phase = null;
      sayRunEnd(v);
      focusAfter = 'result';
      draw();
      return;
    }
    phase = 'run';
    focusAfter = 'run';
    draw();
    const p = set[i].program;
    let lastFrame: { turn: number; pos: Position } | null = null;
    player = playRun(
      p,
      v,
      schedule,
      (turn, pos, line) => {
        main.querySelector('.run-turn')!.textContent = runTurnWords(turn);
        main.querySelector('.run-line')!.textContent = ranWords(line, p.lines.length);
        main.querySelector('.jars')!.replaceWith(jars(p, pos, 'The jars'));
        lastFrame = { turn, pos };
      },
      () => {
        // Only a run that ended (or was skipped to its end) leaves its jars beside the result; a run another tab's
        // write cancelled leaves nothing (R1b.2-3).
        if (lastFrame) ranTo.set(todayKey(i), lastFrame);
        player = null;
        phase = null;
        sayRunEnd(v);
        focusAfter = 'result';
        draw();
      },
    );
  }

  /** "Just run it" on another tab's open bet: settled here as "Just run it" (as a reload would), and its result shown. */
  function settleOther() {
    const i = record.bets.length - 1;
    if (phase === 'bonus' || !record.bets[i]?.open) return;
    if (adopt('write')) {
      // That tab settled it (or moved the day on) first: show where the day is, and write nothing.
      if (record.at > i) movedOn();
      focusAfter = record.at > i ? (record.at < SET_SIZE ? 'program' : 'day') : 'result';
      draw();
      return;
    }
    if (gone()) return;
    record = settleOpen(record);
    justFinished = record.at === SET_SIZE;
    const mine = record.bets[i];
    // Its result shows at once, as with reduced motion: how the run ends is said once (AC-48).
    sayRunEnd(verdictOf(set[i]));
    // A day change may already have kept this bet in the past results (another tab settled it there): then this
    // tab's write is refused, and the bet is not this tab's to report again (R4.1-1).
    const kept = readPast(store, owner).days.some((d) => d.day === record.day && d.bets.some((b) => b.id === mine.id && b.at === mine.at));
    countSettled(mine.id, mine.side);
    const wrote = save();
    saveRow(rowOfDaily(mine, record.day));
    if (wrote || !kept) {
      trackBet(set[i], mine.side, mine.correct);
      if (justFinished) track('day_done', { chips: replay(record.bets).after });
    }
    focusAfter = 'result';
    draw();
  }

  /** This tab now shows a later program than before (another tab moved the day on): what was for the old one goes. */
  function movedOn() {
    hush();
    noticeOn = null;
    stake = 10;
    firstTurnOf = null;
    checkOf = null;
  }

  function next() {
    stopRun();
    hush();
    if (shown !== null || adopt('write')) {
      // This tab was behind: go to where the day is, without writing.
      shown = null;
      noticeOn = null;
      linkNotice = null;
      justFinished = false;
      stake = 10;
      focusAfter = record.at < SET_SIZE ? 'program' : 'day';
      draw();
      return;
    }
    if (gone()) return;
    if (record.bets.length <= record.at) return;
    linkNotice = null;
    // "Next program" shows only under a settled result: another tab's open bet shows locked, with "Just run it"
    // (D-26), so there is nothing to settle here (R2.2-2).
    record = { ...record, at: Math.min(SET_SIZE, record.at + 1) };
    takeKept();
    noticeOn = null;
    stake = 10;
    checkOf = null;
    save();
    focusAfter = record.at < SET_SIZE ? 'program' : 'day';
    draw();
  }

  function reopen(i: number | null) {
    hush();
    reopened = i;
    justFinished = false;
    noticeOn = null;
    checkOf = null;
    focusAfter = i === null ? 'day' : 'result';
    draw();
  }

  function toggleCheck(key: string) {
    checkOf = checkOf === key ? null : key;
    draw();
    main.querySelector<HTMLElement>('.check-toggle')?.focus();
  }

  // Another tab of the page wrote the day record: follow it at once (a page restored from the back-forward cache too).
  const follow = (e: Event) => {
    if (e instanceof StorageEvent && e.key !== null && e.key !== dayKeyOf(owner)) return;
    if (e.type === 'pageshow' && !(e as PageTransitionEvent).persisted) return;
    const before = record;
    if (!adopt('event')) return;
    shown = null;
    justFinished = false;
    // On another route the record is taken and nothing else: a More run, an answer on Why? and a start on The one
    // nobody knows stay, and Today draws from the record when the player comes back (R3.1-2).
    if (route.name !== 'today') {
      if (record.at !== before.at) {
        noticeOn = null;
        stake = 10;
      }
      return;
    }
    stopRun();
    if (record.at !== before.at) movedOn();
    if (document.hasFocus()) focusAfter = record.at !== before.at ? (record.at < SET_SIZE ? 'program' : 'day') : 'result';
    draw();
  };
  window.addEventListener('storage', follow);
  window.addEventListener('pageshow', follow);
  window.addEventListener('storage', onSaid);

  // Another tab bet a "More programs" or shared program: take its record (a program shown here may now be bet).
  const onMore = (e: Event) => {
    // A page back from the back-forward cache missed every event while away: it reads the "More programs" bets and,
    // signed in, the saved rows again. Another tab may have deleted them, or bet more (R5.F1-2).
    const back = e.type === 'pageshow' && (e as PageTransitionEvent).persisted;
    if (!back && (!(e instanceof StorageEvent) || e.key !== moreKeyOf(owner))) return;
    more = readMore(store, owner);
    if (back) readSaved();
    // The program this tab offered was bet in another tab: show that bet here, and say so, instead of moving on to
    // another program without a word (acceptance/m3.md, observation 2).
    if (route.name === 'more' && moreOffered !== null && more.played.some((b) => b.id === moreOffered)) {
      moreShown = moreElsewhere = moreOffered;
      firstTurnOf = null;
    }
    // The focus stays on its control, or goes to the heading when the program changed or the control went (R6.1-3).
    if ((route.name === 'more' || route.name === 'p') && moreRunning === null) drawKeepingFocus();
  };
  window.addEventListener('storage', onMore);
  window.addEventListener('pageshow', onMore);

  // A menu link, a day card link, a shared link opened in this tab, or the browser's back and forward.
  const onHash = () => {
    stopRun();
    hush();
    reopened = null;
    applyRoute(routeOf(window.location.hash));
    focusAfter = route.name !== 'today' ? 'screen' : record.at < SET_SIZE ? 'program' : 'day';
    draw();
  };
  window.addEventListener('hashchange', onHash);

  /** This person's history in this browser (the guest's), or the account's saves still to send. */
  const localRows = (): ResultRow[] => (person ? readQueue(store, person.id) : historyRows(store, owner));

  /** Drops this person's records from this browser: day record, past results, "More programs" bets, saves to send. */
  function dropRecords() {
    stopRun();
    // The guest's results answered "No" at a sign-in were kept as the guest's; the list of them goes with them.
    dropOwner(store, owner);
  }

  /**
   * The person's records start afresh on this page from what storage holds now. The fresh day record is not written
   * until the next bet, so that another tab of this person still sees the deletion (R5.1-1).
   */
  function restart() {
    stopRun();
    hush();
    phase = null;
    placed.clear();
    shown = reopened = noticeOn = moreShown = moreOffered = moreElsewhere = null;
    firstTurnOf = checkOf = null;
    justFinished = false;
    savedRows = [];
    more = readMore(store, owner);
    openDay(dayNumber(now()), false, false);
  }

  /** "Delete my history" (AC-43): the browser's copy goes, and the person's records start afresh on this page. */
  function clearLocal() {
    dropRecords();
    restart();
  }

  /** This person's day record was removed from storage by another tab (or "Yes" for the guest) since this page wrote it. */
  const deletedElsewhere = () => !forgotten && written && storedDay(store, owner) === null;

  /** Starts afresh after a deletion elsewhere, and draws; the screen of My record and the admin panel read again. */
  function startAfresh() {
    restart();
    if (route.name === 'stats' || route.name === 'admin') records.enter(route.name);
    focusAfter = document.hasFocus() && main.contains(document.activeElement) ? (route.name === 'today' ? 'program' : 'screen') : null;
    draw();
  }

  /**
   * The stored day record of this day has fewer bets than this page's. It is asked only at an event or a return, when
   * the page's record is the one it last wrote or took; and a tab writes a day record only after taking any longer
   * one it finds (`adopt`). So only a deletion followed by a new bet makes it shorter: in another tab, before this page
   * heard the deletion, as a page back from the back-forward cache, which hears nothing while away, or a tab that got
   * only the later event. Nothing this page holds may then be written back (R5.3-3). A record as long or longer is
   * taken by `follow`.
   */
  const replacedElsewhere = () => {
    const stored = readDay(store, record.day, owner);
    return stored !== null && stored.bets.length < record.bets.length;
  };

  /** Before a bet is written: if the records were deleted elsewhere, start afresh and take no bet (R5.1-1). */
  function gone(): boolean {
    if (!deletedElsewhere()) return false;
    startAfresh();
    return true;
  }

  // Another tab removed this person's day record ("Delete my history", "Delete my account", "Yes" for the guest), or
  // cleared the storage: start afresh from what is stored (R5.1-1).
  const onGone = (e: Event) => {
    if (stopped || forgotten) return;
    if (e instanceof StorageEvent) {
      if (e.key !== null && e.key !== dayKeyOf(owner)) return;
      // A page back from the back-forward cache heard no storage event while it was away.
    } else if (!(e.type === 'pageshow' && (e as PageTransitionEvent).persisted)) return;
    // What storage holds decides, not the event: the day record this page wrote is gone, or replaced by a shorter one
    // (R5.3-3). (The "More programs" bets are read again by onMore at their own event, and betMore reads them before
    // each write.)
    if (!deletedElsewhere() && !replacedElsewhere()) return;
    startAfresh();
  };
  window.addEventListener('storage', onGone);
  window.addEventListener('pageshow', onGone);

  const download =
    opts.download ??
    ((name: string, text: string) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = el('a', { href: url, download: name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  const records = recordScreens({
    person,
    cloud,
    bank,
    today: () => dayNumber(now()),
    localRows,
    clearLocal,
    redraw: (focus) => {
      if (stopped) return;
      draw();
      if (focus) main.querySelector<HTMLElement>(focus)?.focus();
    },
    download,
    now,
    waiting: () => holding,
    signInOffered: opts.signInOffered === true,
  });

  applyRoute(routeOf(window.location.hash));
  if (takeKept()) save();
  startRecordCheck();
  draw();
  return {
    record: () => record,
    leave: () => {
      // Nothing is written for a person whose records were deleted here or in another tab (R5.1-1).
      if (forgotten || stopped || deletedElsewhere()) return;
      // Another tab's newer record first (it may have settled this bet already), as every writer does (R5.F1-1).
      adopt('write');
      const i = record.bets.length - 1;
      const bet = record.bets[i];
      // This page's own bonus step: its locked side is settled now, for its owner (AC-40).
      if (phase === 'bonus' && bet?.open && placed.get(i) === betKey(bet)) {
        record = settleOpen(record);
        const settled = record.bets[i];
        countSettled(settled.id, settled.side);
        save();
        // Queued, not sent: at a sign-out there is no session, and at a change of account the shared client already
        // holds the next one's. It is sent at this account's next sign-in here.
        if (person) enqueue(store, person.id, rowOfDaily(settled, record.day));
        trackBet(set[i], settled.side, settled.correct);
        if (record.at === SET_SIZE) track('day_done', { chips: replay(record.bets).after });
      }
      phase = null;
      stopRun();
    },
    forget: () => {
      forgotten = true;
      dropRecords();
    },
    sync: () => {
      if (stopped || forgotten) return;
      // (No takeKept here: the bets "Yes" leaves in the past results always come after a program the day record has
      // not reached, so they join it later, in next(), place() or applyDaily().)
      follow(new Event('wis-sync'));
      more = readMore(store, owner);
      if (route.name === 'stats') records.enter('stats');
      if (route.name !== 'today' && moreRunning === null) draw();
      void flush();
    },
    release: () => {
      if (!holding || stopped) return;
      holding = false;
      if (!cloud) checkingRecord = false;
      if (route.name === 'stats' || route.name === 'admin') records.enter(route.name);
      if (!player) draw();
    },
    stop: () => {
      stopped = true;
      runSaid.remove();
      stopRun();
      cancelCountdown?.();
      window.removeEventListener('storage', follow);
      window.removeEventListener('pageshow', follow);
      window.removeEventListener('storage', onSaid);
      window.removeEventListener('storage', onMore);
      window.removeEventListener('pageshow', onMore);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('storage', onGone);
      window.removeEventListener('pageshow', onGone);
      waiting.forEach((w) => w.cancel());
      if (making.state === 'checking') making.job.cancel();
      closeChallenge();
    },
  };
}
