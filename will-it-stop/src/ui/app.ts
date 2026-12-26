/**
 * Today (`#/`, SPEC section 4) at milestone 1a: today's five, one at a time. Read the program, choose a stake, bet
 * "It stops" or "It never stops"; the result says right or wrong, the chips won or lost and the referee's proof;
 * "Next program"; after the fifth, the day card. The bonus guess, "Show the first turn", the animated run and
 * "Check it yourself" are milestone 1b's. Every route opens Today (the others arrive in later milestones).
 */
import { loadBank, type Puzzle } from '../core/bank';
import { allowedStakes, chipsDelta, replay, STAKES } from '../core/chips';
import { dayNumber, todaysFive } from '../core/day';
import { MSG, chipsWords, placeWords, proofSentences, rightWords } from '../core/messages';
import { JARS } from '../core/program';
import { judge, neverStops, type Verdict } from '../core/referee';
import { CARD_NOTE, WORDS_TITLE, WORD_RULES, programSentences } from '../core/render';
import { browserStore, DAY_KEY, freshDay, readDay, writeDay, type DayRecord, type KV, type Side } from '../lib/day-store';
import { el, clear } from './dom';

export interface AppOptions {
  /** The puzzles to draw today's five from (the bank by default). */
  bank?: unknown;
  /** The clock (milliseconds since 1970, UTC). */
  now?: () => number;
  store?: KV;
}

export interface App {
  /** The day record as it stands (for tests). */
  record(): DayRecord | null;
  /** Removes the page's window listeners (for tests). */
  stop(): void;
}

const SET_SIZE = 5;

export function mountApp(root: HTMLElement, opts: AppOptions = {}): App {
  const main = root.querySelector<HTMLElement>('#main') ?? root.appendChild(el('main', { id: 'main' }));
  const store = opts.store ?? browserStore();
  const now = opts.now ?? Date.now;

  const showError = () => {
    clear(main);
    main.append(el('p', { class: 'intro' }, MSG.intro), el('p', { class: 'error', role: 'alert' }, MSG.readError));
  };

  let bank: Puzzle[];
  let set: Puzzle[];
  let record: DayRecord;
  /** The puzzles of `ids`, or null when one is not in the bank. */
  const puzzlesOf = (ids: number[]): Puzzle[] | null => {
    const out = ids.map((id) => bank.find((b) => b.id === id));
    return out.every((p) => p !== undefined) ? (out as Puzzle[]) : null;
  };
  try {
    bank = loadBank(opts.bank);
    const day = dayNumber(now());
    const stored = readDay(store, day);
    // A day already begun keeps its five ids. If one is no longer in the bank, the day starts again from the bank
    // (D-8): an error a reload cannot clear would leave the player stuck until 00:00 UTC.
    const kept = stored && puzzlesOf(stored.ids);
    if (stored && kept) {
      set = kept;
      record = stored;
    } else {
      set = todaysFive(bank, day);
      record = freshDay(day, set.map((p) => p.id));
      writeDay(store, record);
    }
  } catch {
    showError();
    return { record: () => null, stop: () => undefined };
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
  let focusAfter: 'program' | 'result' | 'day' | null = null;
  /** True from the fifth bet until the page draws something else: the fifth result shows above the day card. */
  let justFinished = false;
  /**
   * A program this tab tried to bet on after another tab had already bet it and moved on: its result shows (with
   * `notice`) until "Next program" takes this tab to where the day is.
   */
  let shown: number | null = null;
  let notice: string | null = null;

  /**
   * Takes the stored record when another tab has moved this day further, and says whether it did. Bets in a day only
   * append, so the record with more bets (or, with as many, the later place) is the newer one; a tab whose own bet is
   * the newest keeps it and writes it.
   */
  function adopt(): boolean {
    const stored = readDay(store, record.day);
    if (!stored) return false;
    const newer = stored.bets.length > record.bets.length || (stored.bets.length === record.bets.length && stored.at > record.at);
    const puzzles = newer ? puzzlesOf(stored.ids) : null;
    if (!puzzles) return false;
    set = puzzles;
    record = stored;
    return true;
  }

  const save = () => writeDay(store, record);

  function programCard(p: Puzzle): HTMLElement {
    return el(
      'div',
      { class: 'card' },
      el('ol', { class: 'program' }, ...programSentences(p.program).map((s) => el('li', {}, s))),
      el('p', { class: 'note' }, CARD_NOTE),
      el(
        'details',
        { class: 'words' },
        el('summary', {}, WORDS_TITLE),
        el('dl', {}, ...WORD_RULES.flatMap(([word, rule]) => [el('dt', {}, word), el('dd', {}, rule)])),
      ),
    );
  }

  function jars(p: Puzzle): HTMLElement {
    return el(
      'ul',
      { class: 'jars', 'aria-label': 'The jars at the start' },
      ...p.program.start.map((v, i) => el('li', { class: `jar jar-${JARS[i]}` }, el('span', { class: 'swatch', 'aria-hidden': 'true' }), `${JARS[i]} `, el('b', {}, String(v)))),
    );
  }

  function resultBlock(i: number, withNext: boolean): HTMLElement {
    const p = set[i];
    const bet = record.bets[i];
    const box = el(
      'section',
      { class: `result ${bet.correct ? 'is-right' : 'is-wrong'}`, 'aria-labelledby': `result-${i}` },
      el('h3', { id: `result-${i}`, class: 'result-heading', tabindex: '-1' }, bet.correct ? MSG.right : MSG.wrong),
      el('p', { class: 'chips-won' }, chipsWords(bet.chipsDelta)),
      el('div', { class: 'proof' }, ...proofSentences(p.program, verdictOf(p)).map((s) => el('p', {}, s))),
    );
    if (withNext) box.append(el('button', { type: 'button', class: 'next', onclick: next }, MSG.next));
    return box;
  }

  function playScreen(i: number): HTMLElement {
    const p = set[i];
    const r = replay(record.bets);
    const balance = r.before[i];
    const bet = record.bets[i];
    const section = el(
      'section',
      { class: 'play', 'aria-labelledby': 'program-heading' },
      el(
        'div',
        { class: 'status' },
        el('h2', { id: 'program-heading', tabindex: '-1' }, `Program ${placeWords(i + 1, SET_SIZE)}`),
        el('p', { class: 'chips' }, `${MSG.chips}: `, el('strong', { class: 'balance' }, String(bet ? r.afterEach[i] : balance))),
      ),
    );
    if (notice && bet) section.append(el('p', { class: 'notice', role: 'status' }, notice));
    if (!bet && r.loaned[i]) section.append(el('p', { class: 'loan', role: 'status' }, MSG.loan));
    section.append(programCard(p), jars(p));
    if (!bet) {
      const allowed = allowedStakes(balance);
      if (!allowed.includes(stake as never)) stake = allowed[0];
      section.append(
        el(
          'fieldset',
          { class: 'stake' },
          el('legend', {}, MSG.stake),
          ...STAKES.map((s) =>
            el(
              'label',
              { class: 'stake-option' },
              el('input', {
                type: 'radio',
                name: 'stake',
                value: String(s),
                checked: s === stake,
                disabled: !allowed.includes(s),
                onchange: () => (stake = s),
              }),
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
      );
    } else {
      section.append(resultBlock(i, i < SET_SIZE - 1));
    }
    return section;
  }

  function dayCard(): HTMLElement {
    const r = replay(record.bets);
    const right = record.bets.filter((b) => b.correct).length;
    const marks = record.bets.map((b) => (b.correct ? '\u25A0' : '\u25A1')).join('');
    return el(
      'section',
      { class: 'day-card', 'aria-labelledby': 'day-heading' },
      el('h2', { id: 'day-heading', tabindex: '-1' }, MSG.dayTitle),
      el('p', { class: 'day-chips' }, `${MSG.chips}: `, el('strong', {}, String(r.after))),
      el('p', { class: 'day-right' }, rightWords(right, SET_SIZE)),
      el('p', { class: 'marks', role: 'img', 'aria-label': record.bets.map((b) => (b.correct ? 'right' : 'wrong')).join(', ') }, marks),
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
    );
  }

  function reviewScreen(i: number): HTMLElement {
    const p = set[i];
    return el(
      'section',
      { class: 'play review', 'aria-labelledby': 'program-heading' },
      el('div', { class: 'status' }, el('h2', { id: 'program-heading', tabindex: '-1' }, `Program ${placeWords(i + 1, SET_SIZE)}`)),
      programCard(p),
      jars(p),
      resultBlock(i, false),
      el('button', { type: 'button', class: 'back', onclick: () => reopen(null) }, MSG.backToDay),
    );
  }

  function draw() {
    try {
      clear(main);
      main.append(el('p', { class: 'intro' }, MSG.intro));
      if (reopened !== null) main.append(reviewScreen(reopened));
      else if (shown !== null) main.append(playScreen(shown));
      else if (record.at < SET_SIZE) main.append(playScreen(record.at));
      else {
        // Right after the fifth bet its result stays above the day card.
        if (justFinished) main.append(playScreen(SET_SIZE - 1));
        main.append(dayCard());
      }
    } catch {
      // Nothing the page draws is left half drawn: the read error instead of an empty page.
      showError();
      return;
    } finally {
      notice = null;
    }
    const target =
      focusAfter === 'program'
        ? main.querySelector<HTMLElement>('#program-heading')
        : focusAfter === 'result'
          ? main.querySelector<HTMLElement>('.result-heading')
          : focusAfter === 'day'
            ? main.querySelector<HTMLElement>('#day-heading')
            : null;
    focusAfter = null;
    target?.focus();
  }

  function place(side: Side) {
    const i = record.at;
    if (record.bets.length !== i || i >= SET_SIZE) return;
    if (adopt()) {
      // Another tab has bet this program already: show its result, and take no second bet on it.
      notice = MSG.otherTab;
      if (record.at > i && i < SET_SIZE - 1) shown = i;
      else justFinished = record.at === SET_SIZE && i === SET_SIZE - 1;
      focusAfter = 'result';
      draw();
      return;
    }
    const r = replay(record.bets);
    const balance = r.before[i];
    const s = allowedStakes(balance).includes(stake as never) ? stake : 10;
    const v = verdictOf(set[i]);
    const correct = side === 'stops' ? v.kind === 'stops' : neverStops(v);
    const delta = chipsDelta({ stake: s, correct });
    const bets = [...record.bets, { id: set[i].id, side, stake: s, correct, bonus: null, bonusCorrect: null, chipsDelta: delta, at: new Date(now()).toISOString() }];
    // The fifth bet ends the set: the day card shows at once, under its result.
    justFinished = i === SET_SIZE - 1;
    record = { ...record, bets, at: justFinished ? SET_SIZE : i };
    save();
    focusAfter = 'result';
    draw();
  }

  function next() {
    if (shown !== null || adopt()) {
      // This tab was behind: go to where the day is, without writing.
      shown = null;
      justFinished = false;
      stake = 10;
      focusAfter = record.at < SET_SIZE ? 'program' : 'day';
      draw();
      return;
    }
    if (record.bets.length <= record.at) return;
    record = { ...record, at: record.at + 1 };
    stake = 10;
    save();
    focusAfter = record.at < SET_SIZE ? 'program' : 'day';
    draw();
  }

  function reopen(i: number | null) {
    reopened = i;
    justFinished = false;
    focusAfter = i === null ? 'day' : 'result';
    draw();
  }

  // Another tab of the page wrote the day record: follow it at once (a page restored from the back-forward cache too).
  const follow = (e: Event) => {
    if (e instanceof StorageEvent && e.key !== null && e.key !== DAY_KEY) return;
    if (e.type === 'pageshow' && !(e as PageTransitionEvent).persisted) return;
    const before = record;
    if (!adopt()) return;
    shown = null;
    justFinished = false;
    if (record.at !== before.at) stake = 10;
    if (document.hasFocus()) focusAfter = record.at !== before.at ? (record.at < SET_SIZE ? 'program' : 'day') : 'result';
    draw();
  };
  window.addEventListener('storage', follow);
  window.addEventListener('pageshow', follow);

  draw();
  return {
    record: () => record,
    stop: () => {
      window.removeEventListener('storage', follow);
      window.removeEventListener('pageshow', follow);
    },
  };
}
