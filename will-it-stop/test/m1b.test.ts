// @vitest-environment jsdom
/**
 * Milestone 1b on the Today page under jsdom: AC-8 (the bonus guess), AC-9 ("Show the first turn"), AC-10 (the run,
 * with a manual timer), AC-12 ("Check it yourself"), AC-13 (reloads at each step), and the carried findings R1a.2-1
 * (a stored place of 4 with five bets) and R1a.2-3 (two-tab paths), plus two tabs betting in the same second.
 * e2e/m1b.spec.ts plays the same in a real browser, with the page clock and the keyboard (AC-15).
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Puzzle } from '../src/core/bank';
import { rightBonus, bonusesFor, BONUS_WORDS } from '../src/core/bonus';
import { DAY_ONE } from '../src/core/day';
import { numberWords } from '../src/core/numbers';
import { run } from '../src/core/interpret';
import { JARS } from '../src/core/program';
import { judge } from '../src/core/referee';
import { DAY_KEY, settleOpen, type DayRecord, type KV } from '../src/lib/day-store';
import { mountApp, type AppOptions } from '../src/ui/app';
import { lastCheckTurn } from '../src/ui/check';
import { frameMs, frames, lastTurnShown, MAX_FRAMES, type Schedule } from '../src/ui/run';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const NOON = DAY_ONE + 12 * 3600_000;

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

/** A timer the test runs by hand: `run()` fires every pending callback in turn, adding up their delays. */
function manualTimer() {
  const queue: { fn: () => void; ms: number; live: boolean }[] = [];
  let elapsed = 0;
  const schedule: Schedule = (fn, ms) => {
    const job = { fn, ms, live: true };
    queue.push(job);
    return () => (job.live = false);
  };
  return {
    schedule,
    pending: () => queue.filter((j) => j.live).length,
    elapsed: () => elapsed,
    /** Fires the next pending callback. */
    tick() {
      const job = queue.find((j) => j.live);
      if (!job) return false;
      job.live = false;
      elapsed += job.ms;
      job.fn();
      return true;
    },
    run() {
      let n = 0;
      while (this.tick()) if (++n > 10_000) throw new Error('the run never ends');
    },
  };
}

/** The fixtures as today's five: F1 (stops, 4), F3 (circle 0/5), F4 (grows), F5 (grows), F2 (stops, 111). */
const BANK: Puzzle[] = [
  { id: 101, tier: 1, verdict: 'stops', program: F.F1 },
  { id: 103, tier: 2, verdict: 'circle', program: F.F3 },
  { id: 104, tier: 3, verdict: 'grows', program: F.F4 },
  { id: 105, tier: 4, verdict: 'grows', program: F.F5 },
  { id: 102, tier: 5, verdict: 'stops', program: F.F2 },
];

function start(opts: AppOptions = {}) {
  document.body.innerHTML = body;
  const store = (opts.store as ReturnType<typeof memory>) ?? memory();
  const timer = manualTimer();
  const app = mountApp(document.getElementById('app')!, { now: () => NOON, store, bank: BANK, schedule: timer.schedule, reducedMotion: () => false, ...opts });
  return { app, store, timer };
}

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const text = (sel: string) => $(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string) => $$('button').find((b) => b.textContent === name);
const press = (name: string) => {
  const b = button(name);
  if (!b) throw new Error(`no button "${name}"`);
  b.click();
};
const chooseStake = (s: number) => {
  const r = $<HTMLInputElement>(`input[name="stake"][value="${s}"]`)!;
  r.checked = true;
  r.dispatchEvent(new Event('change'));
};
const stored = (store: ReturnType<typeof memory>): DayRecord => JSON.parse(store.map.get(DAY_KEY)!);

beforeEach(() => localStorage.clear());

describe('AC-8 the bonus guess', () => {
  it('after "It stops": the side and stake are locked, three guesses and "Just run it"; the bet is stored open', () => {
    const { store } = start();
    chooseStake(25);
    press('It stops');
    expect(text('#bonus-heading')).toBe('You bet 25 chips that it stops.');
    expect(document.activeElement).toBe($('#bonus-heading'));
    expect($$('.bonus-options button').map((b) => b.textContent)).toEqual(['Within 10 turns', '11 to 50 turns', 'More than 50 turns', 'Just run it']);
    expect($('.sides')).toBeNull();
    expect($('input[name="stake"]')).toBeNull();
    expect($('.result')).toBeNull();
    expect(stored(store).bets).toEqual([expect.objectContaining({ id: 101, side: 'stops', stake: 25, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 25, open: true })]);
    expect(text('.balance')).toBe('100');
  });

  it('after "It never stops": two guesses and "Just run it"', () => {
    start();
    press('It never stops');
    expect(text('#bonus-heading')).toBe('You bet 10 chips that it never stops.');
    expect($$('.bonus-options button').map((b) => b.textContent)).toEqual(['It goes round in circles', 'It never repeats', 'Just run it']);
  });

  /** Plays to program `i` with "Just run it", then bets `side` with `bonus` and returns the result's chips. */
  const playTo = (i: number, side: 'It stops' | 'It never stops', bonus: string) => {
    const t = start({ reducedMotion: () => true });
    for (let k = 0; k < i; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press(side);
    press(bonus);
    return { ...t, chips: text('.chips-won'), bonusLine: text('.bonus-result'), last: stored(t.store).bets[i] };
  };

  it.each([
    // program index, side, bonus, chips line, bonus line, stored bonus, stored bonusCorrect
    [0, 'It stops', 'Within 10 turns', 'You won 20 chips: 10 for the call and 10 for the bonus.', 'Your bonus guess, "Within 10 turns", was right.', 'short', true],
    [0, 'It stops', '11 to 50 turns', 'You won 10 chips.', 'Your bonus guess, "11 to 50 turns", was wrong.', 'middle', false],
    [0, 'It stops', 'Just run it', 'You won 10 chips.', null, null, null],
    [0, 'It never stops', 'It goes round in circles', 'You lost 10 chips.', 'Your bonus guess, "It goes round in circles", adds nothing on a wrong call.', 'circle', false],
    [1, 'It never stops', 'It goes round in circles', 'You won 20 chips: 10 for the call and 10 for the bonus.', 'Your bonus guess, "It goes round in circles", was right.', 'circle', true],
    [1, 'It never stops', 'It never repeats', 'You won 10 chips.', 'Your bonus guess, "It never repeats", was wrong.', 'grows', false],
    [2, 'It never stops', 'It never repeats', 'You won 20 chips: 10 for the call and 10 for the bonus.', 'Your bonus guess, "It never repeats", was right.', 'grows', true],
    [4, 'It stops', 'More than 50 turns', 'You won 20 chips: 10 for the call and 10 for the bonus.', 'Your bonus guess, "More than 50 turns", was right.', 'long', true],
    [4, 'It stops', 'Within 10 turns', 'You won 10 chips.', 'Your bonus guess, "Within 10 turns", was wrong.', 'short', false],
  ] as const)('program %i, %s, "%s": %s', (i, side, bonus, chips, line, b, bc) => {
    const r = playTo(i, side, bonus);
    expect(r.chips).toBe(chips);
    expect(r.bonusLine).toBe(line);
    expect(r.last.bonus).toBe(b);
    expect(r.last.bonusCorrect).toBe(bc);
    expect(r.last.open).toBeUndefined();
  });

  it('the right guess for each verdict, at the edges of the turn counts', () => {
    expect(rightBonus({ kind: 'stops', turns: 10, highest: 0n })).toBe('short');
    expect(rightBonus({ kind: 'stops', turns: 11, highest: 0n })).toBe('middle');
    expect(rightBonus({ kind: 'stops', turns: 50, highest: 0n })).toBe('middle');
    expect(rightBonus({ kind: 'stops', turns: 51, highest: 0n })).toBe('long');
    expect(rightBonus(judge(F.F3))).toBe('circle');
    expect(rightBonus(judge(F.F4))).toBe('grows');
    expect(rightBonus(judge(F.F8))).toBe('grows');
    expect(rightBonus(judge(F.F7))).toBeNull();
    expect(bonusesFor('stops').map((b) => BONUS_WORDS[b])).toEqual(['Within 10 turns', '11 to 50 turns', 'More than 50 turns']);
  });

  it('the bonus counts once in the day: chips and the day card', () => {
    const t = start({ reducedMotion: () => true });
    press('It stops');
    press('Within 10 turns'); // +20
    expect(text('.balance')).toBe('120');
    press('Next program');
    expect(text('.balance')).toBe('120');
    expect(stored(t.store).bets[0].chipsDelta).toBe(20);
  });
});

describe('AC-9 "Show the first turn"', () => {
  it('shows the line that ran and the jars after turn 1, costs nothing and says nothing later', () => {
    const { store } = start();
    const before = store.map.get(DAY_KEY);
    press('Show the first turn');
    expect(text('.first-turn p')).toBe('Turn 1: the Otherwise line ran. Otherwise: take 3 from red.');
    expect(text('.first-turn .jars')).toBe('red 9');
    expect($('.first-turn .jars')!.getAttribute('aria-label')).toBe('The jars after turn 1');
    expect(button('Show the first turn')).toBeUndefined();
    expect(text('.balance')).toBe('100');
    expect(store.map.get(DAY_KEY)).toBe(before);
    expect(document.body.textContent).not.toMatch(/Turn 2|stopped after/);
    // The bet still works, and the first turn goes with it.
    press('It stops');
    expect($('.first-turn')).toBeNull();
  });

  it('names a numbered line when one fits (F3: 5 is 4 or more)', () => {
    start({ reducedMotion: () => true });
    press('It stops');
    press('Just run it');
    press('Next program');
    press('Show the first turn');
    expect(text('.first-turn p')).toBe('Turn 1: line 1 ran. 1. If red is 4 or more: take 3 from red.');
    expect(text('.first-turn .jars')).toBe('red 2');
  });

  it('a program already stopped at the start says so', () => {
    const bank = BANK.map((p, i) => (i === 0 ? { ...p, program: { ...F.F1, start: [0] } } : p));
    start({ bank });
    press('Show the first turn');
    expect(text('.first-turn')).toBe('It has stopped before the first turn.');
    expect($('.first-turn')!.getAttribute('role')).toBe('status');
    expect(document.activeElement).toBe($('.first-turn'));
  });

  it('R1b.1-2: the focus goes into the box that replaces the pressed button, not to the page', () => {
    start();
    button('Show the first turn')!.focus();
    press('Show the first turn');
    expect(document.activeElement).toBe($('.first-turn'));
    expect($('.first-turn')!.getAttribute('tabindex')).toBe('-1');
  });
});

describe('AC-10 the run', () => {
  it('frames: at most 120, ending on the last turn; the whole run within about 4.5 s, each frame 30 to 300 ms', () => {
    expect(frames(4)).toEqual([1, 2, 3, 4]);
    expect(frames(0)).toEqual([]);
    expect(frames(111)).toHaveLength(111);
    const long = frames(2000);
    expect(long.length).toBeLessThanOrEqual(MAX_FRAMES);
    expect(long[long.length - 1]).toBe(2000);
    expect(frames(10_000).length).toBeLessThanOrEqual(MAX_FRAMES);
    for (const n of [1, 4, 40, 111, 120]) expect(n * frameMs(n)).toBeLessThanOrEqual(4500 + 300);
    expect(frameMs(1)).toBe(300);
    expect(frameMs(120)).toBe(37);
    expect(lastTurnShown(judge(F.F2))).toBe(111);
    expect(lastTurnShown(judge(F.F3))).toBe(5);
    expect(lastTurnShown(judge(F.F4))).toBe(40);
    expect(lastTurnShown(judge(F.F9))).toBe(40);
  });

  it('F2 (111 turns): the turn number and jars update, and the result appears within 6 seconds of timer time', () => {
    const t = start({ reducedMotion: () => false });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      t.timer.run();
      press('Next program');
    }
    const before = t.timer.elapsed();
    press('It stops');
    press('Just run it');
    expect(text('#run-heading')).toBe('You bet 10 chips that it stops.');
    expect(document.activeElement).toBe($('#run-heading'));
    expect($('.result')).toBeNull();
    expect(text('.run-turn')).toBe('Turn 0');
    t.timer.tick();
    expect(text('.run-turn')).toBe('Turn 1');
    expect(text('.run-line')).toBe('The Otherwise line ran.');
    expect(text('.jars')).toBe('red 82');
    t.timer.tick();
    expect(text('.run-turn')).toBe('Turn 2');
    expect(text('.run-line')).toBe('Line 1 ran.');
    expect(text('.jars')).toBe('red 41');
    t.timer.run();
    expect(t.timer.elapsed() - before).toBeLessThanOrEqual(6000);
    expect(text('.result h3')).toBe('You were right');
    expect(text('.proof p')).toBe('It stopped after 111 turns.');
    expect(document.activeElement).toBe($('.result h3'));
    // The fifth: the day card follows the result, not the run.
    expect(text('.day-right')).toBe('2 of 5 right');
  });

  it('the day card waits for the fifth run to end', () => {
    const t = start({ reducedMotion: () => true });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    t.app.stop();
    const timer = manualTimer();
    document.body.innerHTML = body;
    mountApp(document.getElementById('app')!, { now: () => NOON, store: t.store, bank: BANK, schedule: timer.schedule, reducedMotion: () => false });
    press('It stops');
    press('Just run it');
    expect($('.day-card')).toBeNull();
    expect($('.run')).not.toBeNull();
    timer.run();
    expect($('.day-card')).not.toBeNull();
  });

  it('a program that never stops (F4): a few turns, then the result, within 6 seconds', () => {
    const t = start({ reducedMotion: () => false });
    for (let k = 0; k < 2; k++) {
      press('It stops');
      press('Just run it');
      t.timer.run();
      press('Next program');
    }
    const before = t.timer.elapsed();
    press('It never stops');
    press('It never repeats');
    t.timer.run();
    expect(t.timer.elapsed() - before).toBeLessThanOrEqual(6000);
    // The jars stay at the last turn shown, beside the result.
    expect(text('.jars')).toBe('red 81');
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    expect(text('.result h3')).toBe('You were right');
  });

  it('"Skip to the result" shows it at once, and the timer has nothing left to do', () => {
    const t = start({ reducedMotion: () => false });
    press('It stops');
    press('Just run it');
    t.timer.tick();
    press('Skip to the result');
    expect(text('.result h3')).toBe('You were right');
    expect(document.activeElement).toBe($('.result h3'));
    expect(t.timer.pending()).toBe(0);
  });

  describe('R1b.1-1: a skipped run ends on its last frame, so the jars beside the result are the run\'s end', () => {
    /** The jars at `turn` of `p`, as the page writes them (all values here are short). */
    const jarsAt = (p: (typeof F)[keyof typeof F], turn: number) =>
      run(p, turn).positions[turn].map((v, k) => `${JARS[k]} ${numberWords(v).text}`).join(' ');
    /** Plays programs before `i` by skipping their runs. */
    const skipTo = (i: number) => {
      for (let k = 0; k < i; k++) {
        press('It stops');
        press('Just run it');
        press('Skip to the result');
        press('Next program');
      }
    };

    it('F1, skip after one frame: red 0 (the stop), not red 9 (turn 1)', () => {
      const t = start();
      press('It stops');
      press('Just run it');
      t.timer.tick();
      expect(text('.jars')).toBe('red 9');
      press('Skip to the result');
      expect(text('.proof')).toContain('It stopped after 4 turns.');
      expect(text('.jars')).toBe('red 0');
      expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    });

    it('F1, skip before any frame: the last frame too, not the start', () => {
      start();
      press('It stops');
      press('Just run it');
      press('Skip to the result');
      expect(text('.jars')).toBe('red 0');
      expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    });

    it('F3 (circle 0/5), skip after one frame: the jars at turn J = 5 (here the start\'s), not turn 1\'s', () => {
      const t = start();
      skipTo(1);
      press('It never stops');
      press('Just run it');
      t.timer.tick();
      expect(text('.jars')).toBe(jarsAt(F.F3, 1));
      expect(jarsAt(F.F3, 1)).not.toBe(jarsAt(F.F3, 5));
      press('Skip to the result');
      expect(text('.jars')).toBe(jarsAt(F.F3, 5));
    });

    it('F4 (grows), skip after two frames: the jars at turn 40, where the run ends', () => {
      const t = start();
      skipTo(2);
      press('It never stops');
      press('Just run it');
      t.timer.tick();
      t.timer.tick();
      expect(text('.run-turn')).toBe('Turn 2');
      press('Skip to the result');
      expect(text('.jars')).toBe(jarsAt(F.F4, 40));
    });

    it('nearest case: a run left to end shows the same jars as a skipped one (F1 red 0)', () => {
      const t = start();
      press('It stops');
      press('Just run it');
      t.timer.run();
      expect(text('.jars')).toBe('red 0');
    });
  });

  describe('a run cut short (Manager, acceptance/m1b.md, observation 2)', () => {
    const toProgram = (i: number) => {
      for (let k = 0; k < i; k++) {
        press('It stops');
        press('Just run it');
        press('Skip to the result');
        press('Next program');
      }
    };
    const CUT = 'The run stops showing at turn 40. It would go on like this for ever.';

    it('F4 (grows), the run left to end: says it showed 40 turns and would go on for ever', () => {
      const t = start();
      toProgram(2);
      press('It never stops');
      press('Just run it');
      t.timer.run();
      expect(text('.run-end')).toBe(CUT);
    });

    it('F5 (grows), skipped: the same line', () => {
      start();
      toProgram(3);
      press('It never stops');
      press('Just run it');
      press('Skip to the result');
      expect(text('.run-end')).toBe(CUT);
    });

    it('nearest cases: a run that stops (F1) or comes round (F3) ends where the program does, so no line; nor with no run', () => {
      const t = start();
      press('It stops');
      press('Just run it');
      t.timer.run();
      expect($('.run-end')).toBeNull();
      press('Next program');
      press('It never stops');
      press('Just run it');
      t.timer.run();
      expect($('.run-end')).toBeNull();
      start({ reducedMotion: () => true });
      for (let k = 0; k < 2; k++) {
        press('It stops');
        press('Just run it');
        press('Next program');
      }
      press('It never stops');
      press('Just run it');
      expect($('.run-end')).toBeNull();
    });
  });

  it('with reduced motion there is no run: the result shows at once and no timer is set', () => {
    const t = start({ reducedMotion: () => true });
    press('It stops');
    press('Just run it');
    expect($('.run')).toBeNull();
    expect(text('.result h3')).toBe('You were right');
    expect(t.timer.pending()).toBe(0);
  });

  it('the default reduced-motion check reads the media query', () => {
    document.body.innerHTML = body;
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)' })) as unknown as typeof window.matchMedia;
    try {
      const app = mountApp(document.getElementById('app')!, { now: () => NOON, store: memory(), bank: BANK });
      press('It stops');
      press('Just run it');
      expect(text('.result h3')).toBe('You were right');
      app.stop();
    } finally {
      window.matchMedia = media;
    }
  });

  it('the default timer is setTimeout: the run ends on its own', async () => {
    document.body.innerHTML = body;
    const app = mountApp(document.getElementById('app')!, { now: () => NOON, store: memory(), bank: BANK, reducedMotion: () => false });
    press('It stops');
    press('Just run it');
    // F1's run is 4 frames of 300 ms; wait for the condition, not a fixed time.
    await expect.poll(() => text('.result h3'), { timeout: 5000, interval: 50 }).toBe('You were right');
    app.stop();
  });
});

describe('AC-12 "Check it yourself"', () => {
  const open = (opts: AppOptions = {}, skipTo = 0, side: 'It stops' | 'It never stops' = 'It stops') => {
    const t = start({ reducedMotion: () => true, ...opts });
    for (let k = 0; k < skipTo; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press(side);
    press('Just run it');
    press('Check it yourself');
    return t;
  };
  const go = (n: string) => {
    const box = $<HTMLInputElement>('.check-box')!;
    box.value = n;
    $('.check-go')!.dispatchEvent(new Event('submit', { cancelable: true }));
  };

  it('stops (F1): from the start to the stop turn, forward and back, each turn with its jars and the next line', () => {
    open();
    expect($('.check-toggle')!.getAttribute('aria-expanded')).toBe('true');
    expect($('label[for="check-0-turn"]')!.textContent).toBe('Turn number');
    // The browser's own range check is off, so an out-of-range turn reaches the panel's message (e2e/m1b.spec.ts).
    expect($<HTMLFormElement>('.check-go')!.noValidate).toBe(true);
    expect(text('.check-heading')).toBe('The start');
    expect(text('.check-jars')).toBe('Jars: red 12.');
    expect(text('.check-next')).toBe('Next turn: Otherwise: take 3 from red.');
    expect(button('Back')!.hasAttribute('disabled') || (button('Back') as HTMLButtonElement).disabled).toBe(true);
    press('Forward');
    expect(text('.check-heading')).toBe('After turn 1');
    expect(text('.check-jars')).toBe('Jars: red 9.');
    press('Back');
    expect(text('.check-heading')).toBe('The start');
    go('4');
    expect(text('.check-jars')).toBe('Jars: red 0.');
    expect(text('.check-next')).toBe('The stop rule holds: it stops here.');
    expect(text('.check-last')).toBe('This is the last turn you can check here.');
    expect((button('Forward') as HTMLButtonElement).disabled).toBe(true);
    press('Forward');
    expect(text('.check-heading')).toBe('After turn 4');
  });

  it.each([['5'], ['-1'], ['2.5'], ['abc'], [''], ['1e1']])('a typed turn "%s" outside 0 to 4 is refused with a message, and the turn stays', (n) => {
    open();
    press('Forward');
    go(n);
    expect(text('.check-problem')).toBe('Enter a turn from 0 to 4.');
    expect(text('.check-heading')).toBe('After turn 1');
    go('0');
    expect(text('.check-problem')).toBe('');
    expect(text('.check-heading')).toBe('The start');
  });

  it('circle (F3): the two equal turns are marked and can be jumped to', () => {
    open({}, 1, 'It never stops');
    expect($$('.check-jump').map((b) => b.textContent)).toEqual(['Go to turn 0', 'Go to turn 5']);
    expect($('.check-turn')!.classList.contains('is-marked')).toBe(true);
    expect(text('.check-mark')).toBe('The jars are the same again after turn 5.');
    press('Go to turn 5');
    expect(text('.check-heading')).toBe('After turn 5');
    expect(text('.check-mark')).toBe('The jars are the same as at the start.');
    expect(text('.check-jars')).toBe('Jars: red 5.');
    press('Back');
    expect($('.check-turn')!.classList.contains('is-marked')).toBe(false);
    expect($('.check-mark')).toBeNull();
    expect(lastCheckTurn({ kind: 'circle', first: 7, second: 1500 })).toBe(1500);
  });

  it('grows (F4): up to turn 1,000, each turn says the invariant holds and gives the weighted total', () => {
    open({}, 2, 'It never stops');
    expect(text('.check-invariant')).toBe('The invariant holds here.');
    expect(text('.check-total')).toBe('Weighted total: 1');
    go('1000');
    expect(text('.check-jars')).toBe('Jars: red 2,001.');
    expect(text('.check-total')).toBe('Weighted total: 2,001');
    go('1001');
    expect(text('.check-problem')).toBe('Enter a turn from 0 to 1,000.');
  });

  it('grows with two jars (F5): the total counts each jar by its weight', () => {
    open({}, 3, 'It never stops');
    go('1');
    // Start red 3, blue 0; the Otherwise line adds 2 to blue: 4 x 3 + 1 x 2.
    expect(text('.check-jars')).toBe('Jars: red 3, blue 2.');
    expect(text('.check-total')).toBe('Weighted total: 14');
  });

  it('F9: turn 100 is the last, in short form, named as a number of 31 digits', () => {
    const bank = BANK.map((p, i) => (i === 2 ? { ...p, program: F.F9 } : p));
    open({ bank }, 2, 'It never stops');
    go('100');
    expect(text('.check-last')).toBe('This is the last turn you can check here.');
    const value = $('.check-jars .num')!;
    expect(value.querySelector('[aria-hidden="true"]')!.textContent).toBe('1.26 × 10^30');
    expect(value.querySelector('.visually-hidden')!.textContent).toBe('1.26 × 10^30, a number of 31 digits');
    go('101');
    expect(text('.check-problem')).toBe('Enter a turn from 0 to 100.');
    go('49');
    expect(text('.check-jars')).toBe('Jars: red 562,949,953,421,312.');
  });

  it('trapped (F8): the invariant, and no weighted total', () => {
    const bank = BANK.map((p, i) => (i === 2 ? { ...p, program: F.F8 } : p));
    open({ bank }, 2, 'It never stops');
    expect(text('.check-invariant')).toBe('The invariant holds here.');
    expect($('.check-total')).toBeNull();
    expect(lastCheckTurn(judge(F.F8))).toBe(1000);
    expect(lastCheckTurn(judge(F.F7))).toBeNull();
  });

  describe('R1b.1-2: a focused Back or Forward that turns itself off hands the focus to the turn\'s heading', () => {
    const focusPress = (name: string) => {
      button(name)!.focus();
      press(name);
    };

    it('Forward up to the last turn (F1, turn 4): the heading, not the page', () => {
      open();
      for (let k = 0; k < 3; k++) focusPress('Forward');
      // Nearest case: a Forward that stays on keeps the focus.
      expect(document.activeElement).toBe(button('Forward'));
      focusPress('Forward');
      expect(text('.check-heading')).toBe('After turn 4');
      expect(document.activeElement).toBe($('.check-heading'));
      expect((button('Forward') as HTMLButtonElement).disabled).toBe(true);
    });

    it('Back down to turn 0: the heading, not the page', () => {
      open();
      focusPress('Forward');
      focusPress('Back');
      expect(text('.check-heading')).toBe('The start');
      expect(document.activeElement).toBe($('.check-heading'));
    });

    it('a typed turn that reaches the end leaves the focus in the box', () => {
      open();
      const box = $<HTMLInputElement>('.check-box')!;
      box.focus();
      go('4');
      expect(document.activeElement).toBe(box);
    });
  });

  it('closes again, and is closed on the next program', () => {
    open();
    press('Check it yourself');
    expect($('.check')).toBeNull();
    expect(document.activeElement).toBe($('.check-toggle'));
    press('Check it yourself');
    press('Next program');
    press('It stops');
    press('Just run it');
    expect($('.check')).toBeNull();
  });

  it('short form: 15 digits in full, 16 and more as the first three digits without rounding', () => {
    expect(numberWords(999_999_999_999_999n)).toEqual({ text: '999,999,999,999,999', label: '999,999,999,999,999' });
    expect(numberWords(1_999_999_999_999_999n)).toEqual({ text: '1.99 × 10^15', label: '1.99 × 10^15, a number of 16 digits' });
    expect(numberWords(2n ** 100n).text).toBe('1.26 × 10^30');
    expect(numberWords(42).text).toBe('42');
  });
});

describe('AC-13 reloads', () => {
  it('at the bonus step: the bet counts as "Just run it", the result shows, the side buttons are gone, the chips are those of one bet', () => {
    const t = start();
    chooseStake(50);
    press('It never stops'); // F1 stops: wrong
    t.app.stop();
    const again = start({ store: t.store });
    expect(text('.result h3')).toBe('You were wrong');
    expect(text('.balance')).toBe('50');
    expect($('.sides')).toBeNull();
    expect($('.bonus')).toBeNull();
    expect(stored(t.store).bets).toEqual([expect.objectContaining({ side: 'forever', stake: 50, bonus: null, bonusCorrect: null, chipsDelta: -50 })]);
    expect(stored(t.store).bets[0].open).toBeUndefined();
    again.app.stop();
  });

  it('in the middle of the run: the result, with the bonus as chosen', () => {
    const t = start({ reducedMotion: () => false });
    press('It stops');
    press('Within 10 turns');
    t.timer.tick();
    t.app.stop();
    start({ store: t.store });
    expect(text('.result h3')).toBe('You were right');
    expect(text('.balance')).toBe('120');
    expect($('.run')).toBeNull();
  });

  it('at the fifth bonus step: the day card, with the fifth bet once', () => {
    const t = start({ reducedMotion: () => true });
    for (let k = 0; k < 4; k++) {
      press('It stops');
      press('Just run it');
      press('Next program');
    }
    press('It stops');
    expect(stored(t.store).at).toBe(4);
    t.app.stop();
    start({ store: t.store });
    expect(text('.day-right')).toBe('2 of 5 right');
    expect(stored(t.store)).toMatchObject({ at: 5 });
    expect(stored(t.store).bets).toHaveLength(5);
  });

  it('settleOpen leaves a record without an open bet as it is', () => {
    const r: DayRecord = { v: 1, owner: 'guest', day: 1, ids: [1, 2, 3, 4, 5], bets: [], at: 0 };
    expect(settleOpen(r)).toBe(r);
  });

  it.each([
    ['an open bet that is not the last', [{ open: true }, {}], 1],
    ['an open bet the place has left', [{ open: true }], 1],
    ['an open bet with a bonus', [{ open: true, bonus: 'short', bonusCorrect: true }], 0],
    ['open set to false', [{ open: false }], 0],
    ['a bonus without bonusCorrect', [{ bonus: 'short' }], 1],
    ['an unknown bonus', [{ bonus: 'huge', bonusCorrect: true }], 1],
  ])('a stored record with %s is replaced by a fresh day', (_, bets, at) => {
    const store = memory();
    const base = { id: 0, side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '' };
    const ids = [101, 103, 104, 105, 102];
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids, bets: bets.map((b, i) => ({ ...base, id: ids[i], ...b })), at }));
    start({ store });
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(stored(store).bets).toEqual([]);
  });
});

describe('R1a.2-1 a stored place of 4 with five bets', () => {
  const ids = [101, 103, 104, 105, 102];
  const settled = (i: number) => ({ id: ids[i], side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '' });

  it('opens on the day card (the one way on), not a fifth result with nothing to press', () => {
    const store = memory();
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids, bets: [0, 1, 2, 3, 4].map(settled), at: 4 }));
    start({ store });
    expect(text('.day-right')).toBe('5 of 5 right');
  });

  it('the nearest records still read as before: place 4 with four bets plays program 5; place 5 with five bets is the day card', () => {
    const store = memory();
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids, bets: [0, 1, 2, 3].map(settled), at: 4 }));
    start({ store });
    expect(text('#program-heading')).toBe('Program 5 of 5');
    expect($('.sides')).not.toBeNull();
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids, bets: [0, 1, 2, 3, 4].map(settled), at: 5 }));
    start({ store });
    expect(text('.day-right')).toBe('5 of 5 right');
  });
});

describe('two tabs (R1a.2-3, and the same second)', () => {
  function twoTabs(storeA?: KV, storeB?: KV) {
    const store = memory();
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
    const o = { now: () => NOON, bank: BANK, reducedMotion: () => true };
    const apps = { a: mountApp(roots.a, { ...o, store: storeA ?? store }), b: mountApp(roots.b, { ...o, store: storeB ?? store }) };
    const tab = (k: 'a' | 'b') => ({
      text: (sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      press: (name: string) => [...roots[k].querySelectorAll('button')].find((b) => b.textContent === name)!.click(),
      has: (name: string) => [...roots[k].querySelectorAll('button')].some((b) => b.textContent === name),
      stake: (v: number) => {
        const r = roots[k].querySelector<HTMLInputElement>(`input[name="stake"][value="${v}"]`)!;
        r.checked = true;
        r.dispatchEvent(new Event('change'));
      },
      checked: () => roots[k].querySelector<HTMLInputElement>('input[name="stake"]:checked')?.value ?? null,
    });
    const event = () => window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    return { store, apps, a: tab('a'), b: tab('b'), event, stop: () => (apps.a.stop(), apps.b.stop()) };
  }

  it('R1a.2-3 (1): after following the other tab to the next program, the stake is 10 again', () => {
    const t = twoTabs();
    t.b.stake(50);
    t.a.press('It stops');
    t.a.press('Just run it');
    t.a.press('Next program');
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.checked()).toBe('10');
    t.stop();
  });

  it('R1a.2-3 (1), the nearest case: a stake chosen before an event that does not move the program is kept', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.a.press('Just run it');
    t.event();
    t.b.press('Next program'); // B now on program 2, writes the place
    t.event(); // A follows to program 2
    t.a.stake(25);
    t.b.press('Show the first turn'); // nothing stored changes
    t.event();
    expect(t.a.checked()).toBe('25');
    t.stop();
  });

  it("R1a.2-3 (2): after a late tab's \"Next program\", the stake is 10 again", () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.a.press('Just run it');
    t.a.press('Next program');
    // B missed the event; it chooses 50 and bets program 1, which A has already bet: B shows that result.
    t.b.stake(50);
    t.b.press('It stops');
    expect(t.b.text('.notice')).toBe('This program was already bet in another tab of this page.');
    t.b.press('Next program');
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.checked()).toBe('10');
    t.stop();
  });

  it('R1a.2-3 (3): a late tab showing an old result follows an event to the program the day is on', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.a.press('Just run it');
    t.a.press('Next program');
    t.b.press('It stops'); // late: shows program 1's result
    expect(t.b.text('#program-heading')).toBe('Program 1 of 5');
    t.a.press('It stops');
    t.a.press('Just run it');
    t.a.press('Next program');
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 3 of 5');
    expect(t.b.has('It stops')).toBe(true);
    t.stop();
  });

  it('two tabs betting the same program in the same second end on one bet, the last written, in both tabs', () => {
    // B's store answers its next read from before A's write: both pass the re-read, as two tabs in one second can.
    const shared = memory();
    let stale: string | null | undefined;
    const storeB: KV = {
      get: (k) => (stale !== undefined ? ((v) => ((stale = undefined), v))(stale) : shared.get(k)),
      set: (k, v) => shared.set(k, v),
    };
    const t = twoTabs(shared, storeB);
    stale = shared.get(DAY_KEY);
    t.a.press('It stops');
    t.a.press('Just run it');
    t.b.press('It never stops'); // passes the re-read on the stale value, and writes over A's bet
    t.b.press('Just run it');
    expect(stored(shared).bets.map((b) => b.side)).toEqual(['forever']);
    // A hears B's write and takes it: one bet, B's, in both tabs, with the note in A.
    t.event();
    expect(t.a.text('.result h3')).toBe('You were wrong');
    expect(t.a.text('.balance')).toBe('90');
    expect(t.a.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.b.text('.result h3')).toBe('You were wrong');
    expect(t.b.text('.balance')).toBe('90');
    t.stop();
  });

  it('the same second, in a real order: one storage event for B\'s open bet, one for its settled bet; the notice stays in A until A leaves the program', () => {
    const shared = memory();
    let stale: string | null | undefined;
    const storeB: KV = {
      get: (k) => (stale !== undefined ? ((v) => ((stale = undefined), v))(stale) : shared.get(k)),
      set: (k, v) => shared.set(k, v),
    };
    const t = twoTabs(shared, storeB);
    stale = shared.get(DAY_KEY);
    t.a.press('It stops');
    t.a.press('Just run it');
    t.b.press('It never stops');
    t.event(); // B's open bet: A shows it locked, without its verdict, and says its own bet went
    expect(t.a.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.a.text('#other-open-heading')).toBe('You bet 10 chips that it never stops.');
    expect(t.a.text('.result h3')).toBeNull();
    t.b.press('Just run it');
    t.event(); // B's settled bet: the same bet, settled; A's notice must not go (it did when it lived for one drawing)
    expect(t.a.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.a.text('.balance')).toBe('90');
    // Nearest cases: a redraw in A keeps it; "Next program" leaves the program, and the notice with it.
    t.a.press('Check it yourself');
    expect(t.a.text('.notice')).toBe('This program was already bet in another tab of this page.');
    t.a.press('Next program');
    expect(t.a.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.a.text('.notice')).toBeNull();
    // B follows A to program 2; B never saw its bet replaced, so B shows no notice there or after.
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.text('.notice')).toBeNull();
    t.stop();
  });

  it('R1b.1-3: a bonus step in one tab: the other shows the bet locked, without its verdict, then the result once settled, with no notice', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    expect(t.b.text('#other-open-heading')).toBe('You bet 10 chips that it stops.');
    expect(t.b.text('.other-open-line')).toBe('The bonus guess for this bet is open in another tab of this page.');
    expect(t.b.text('.result')).toBeNull();
    expect(t.b.text('.proof')).toBeNull();
    expect(t.b.text('.balance')).toBe('100');
    expect(t.b.has('It stops')).toBe(false);
    expect(t.b.has('Within 10 turns')).toBe(false);
    t.a.press('Within 10 turns');
    t.event();
    expect(t.b.text('.result h3')).toBe('You were right');
    expect(t.b.text('.balance')).toBe('120');
    // B never bet: the bet it watched is not "already bet" from B's point of view.
    expect(t.b.text('.notice')).toBeNull();
    t.stop();
  });

  it('R1b.1-3, the other form: "Just run it" in A gives B the result and no notice either', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    t.a.press('Just run it');
    t.event();
    expect(t.b.text('.result h3')).toBe('You were right');
    expect(t.b.text('.notice')).toBeNull();
    t.stop();
  });

  it('R1b.1-3: "Just run it" in the watching tab settles the other tab\'s open bet; the betting tab leaves its bonus step', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    t.b.press('Just run it');
    const after = stored(t.store);
    expect(after.bets[0]).toMatchObject({ side: 'stops', bonus: null, bonusCorrect: null });
    expect(after.bets[0].open).toBeUndefined();
    expect(t.b.text('.result h3')).toBe('You were right');
    expect(document.activeElement).toBe(document.querySelector('#tab-b .result-heading'));
    t.event();
    expect(t.a.text('#bonus-heading')).toBeNull();
    expect(t.a.text('.result h3')).toBe('You were right');
    // A's own bet is the stored one, settled: nothing replaced it, so no notice.
    expect(t.a.text('.notice')).toBeNull();
    t.stop();
  });

  it('R1b.1-3: "Just run it" in the watching tab after the betting tab already settled (event missed): the stored bonus stays', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    t.a.press('Within 10 turns');
    const after = stored(t.store);
    t.b.press('Just run it');
    expect(stored(t.store)).toEqual(after);
    expect(t.b.text('.bonus-result')).toBe('Your bonus guess, "Within 10 turns", was right.');
    t.stop();
  });

  it('R1b.1-4: a fifth bet left open in a closed tab: the watching tab can still reach the day card', () => {
    const t = twoTabs();
    for (let k = 0; k < 4; k++) {
      t.a.press('It stops');
      t.a.press('Just run it');
      t.a.press('Next program');
    }
    t.a.press('It stops');
    t.apps.a.stop(); // the tab is closed at its bonus step
    t.event();
    expect(t.b.text('#program-heading')).toBe('Program 5 of 5');
    expect(t.b.has('Just run it')).toBe(true);
    t.b.press('Just run it');
    expect(t.b.text('.day-card h2')).toBe("Today's five");
    expect(t.b.text('.result h3')).toBe('You were right');
    expect(stored(t.store).at).toBe(5);
    t.apps.b.stop();
  });

  it('a reload of another tab settles this tab\'s open bet as "Just run it": this tab leaves its bonus step', () => {
    const t = twoTabs();
    t.a.press('It stops');
    expect(t.a.text('#bonus-heading')).toBe('You bet 10 chips that it stops.');
    // Tab B reloads: it mounts again on the same store and settles the open bet.
    t.apps.b.stop();
    const b2 = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, reducedMotion: () => true, store: t.store });
    expect(stored(t.store).bets[0].open).toBeUndefined();
    t.event();
    expect(t.a.text('#bonus-heading')).toBeNull();
    expect(t.a.text('.result h3')).toBe('You were right');
    // A late bonus click in A (if it were still there) would write nothing: the settle path re-reads first.
    t.apps.a.stop();
    b2.stop();
  });

  /** Tab B reloads: it mounts again on the same store, which settles an open bet as "Just run it" (AC-13). */
  const reloadB = (t: ReturnType<typeof twoTabs>) => {
    t.apps.b.stop();
    t.apps.b = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, reducedMotion: () => true, store: t.store });
  };

  it('R1b.1-5 (1): a bonus at the bonus step after another tab\'s reload settled the bet (event missed) writes nothing', () => {
    const t = twoTabs();
    t.a.press('It stops');
    reloadB(t);
    const after = stored(t.store);
    expect(after.bets[0].open).toBeUndefined();
    expect(after.at).toBe(0); // the same length and place: only the open mark tells the records apart
    t.a.press('Within 10 turns');
    expect(stored(t.store)).toEqual(after);
    expect(t.a.text('.result h3')).toBe('You were right');
    expect(t.a.text('.bonus-result')).toBeNull();
    expect(t.a.text('.balance')).toBe('110');
    t.stop();
  });

  it('R1b.1-5 (1), the nearest case: with no other tab, the same bonus is written', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.a.press('Within 10 turns');
    expect(stored(t.store).bets[0]).toMatchObject({ bonus: 'short', bonusCorrect: true });
    expect(t.a.text('.balance')).toBe('120');
    t.stop();
  });

  it('R1b.1-5 (2): a bonus step settled elsewhere is over: another tab\'s next open bet is not shown as this tab\'s own', () => {
    const t = twoTabs();
    t.a.press('It stops');
    reloadB(t);
    t.event();
    t.a.press('Next program');
    t.event();
    t.b.press('It never stops'); // B's open bet on program 2
    t.event();
    expect(t.a.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.a.has('It goes round in circles')).toBe(false);
    expect(t.a.text('#bonus-heading')).toBeNull();
    expect(t.a.text('#other-open-heading')).toBe('You bet 10 chips that it never stops.');
    t.stop();
  });

  it('a bonus chosen after another tab settled the bet writes nothing and shows the stored result', () => {
    const t = twoTabs();
    t.a.press('It stops');
    t.event();
    // B settles A's open bet as "Just run it" and moves the day on (A misses the events).
    t.b.press('Just run it');
    t.b.press('Next program');
    const after = stored(t.store);
    t.a.press('Within 10 turns');
    expect(stored(t.store)).toEqual(after);
    expect(t.a.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.a.text('.bonus-result')).toBeNull();
    t.stop();
  });

  it('an event during the run ends the run and shows where the day is', () => {
    const shared = memory();
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const timer = manualTimer();
    const a = mountApp(document.getElementById('tab-a')!, { now: () => NOON, bank: BANK, store: shared, schedule: timer.schedule, reducedMotion: () => false });
    const b = mountApp(document.getElementById('tab-b')!, { now: () => NOON, bank: BANK, store: shared, reducedMotion: () => true });
    const tabA = document.getElementById('tab-a')!;
    const tabB = document.getElementById('tab-b')!;
    const click = (root: HTMLElement, name: string) => [...root.querySelectorAll('button')].find((x) => x.textContent === name)!.click();
    click(tabA, 'It stops');
    click(tabA, 'Just run it');
    expect(tabA.querySelector('.run')).not.toBeNull();
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    click(tabB, 'Next program');
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    expect(tabA.querySelector('.run')).toBeNull();
    expect(tabA.querySelector('#program-heading')!.textContent).toBe('Program 2 of 5');
    expect(timer.pending()).toBe(0);
    a.stop();
    b.stop();
  });
});
