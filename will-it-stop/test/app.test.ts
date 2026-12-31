// @vitest-environment jsdom
/**
 * The Today page under jsdom: AC-6 (what the first visit shows), AC-7 (the chips on screen), AC-11 (the result's
 * words on F1, F3, F4 and F5), AC-14 (next, "2 of 5", the day card and its lines), the stored day record, a blocked
 * store, and the read error. e2e/m1a.spec.ts plays the same in a real browser.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Puzzle } from '../src/core/bank';
import { DAY_ONE } from '../src/core/day';
import { browserStore, DAY_KEY, type KV } from '../src/lib/day-store';
import { mountApp, type AppOptions } from '../src/ui/app';
import { CHIP_CASES } from './chip-cases';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const NOON = DAY_ONE + 12 * 3600_000;

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};

function start(opts: AppOptions = {}) {
  document.body.innerHTML = body;
  const store = opts.store ?? memory();
  // Reduced motion by default here: the result shows at once (the run has its own tests in test/m1b.test.ts).
  const app = mountApp(document.getElementById('app')!, { now: () => NOON, store, reducedMotion: () => true, ...opts });
  return { app, store };
}

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const text = (sel: string) => $(sel).textContent!.replace(/\s+/g, ' ').trim();
const button = (name: string) => $$('button').find((b) => b.textContent === name)!;
const chooseStake = (s: number) => {
  const r = $<HTMLInputElement>(`input[name="stake"][value="${s}"]`);
  r.checked = true;
  r.dispatchEvent(new Event('change'));
};
/** A side tap and then "Just run it" (the bonus step of AC-8 is tested in test/m1b.test.ts). */
const bet = (side: 'It stops' | 'It never stops', stake?: number) => {
  if (stake) chooseStake(stake);
  button(side).click();
  button('Just run it')?.click();
};

/** A bank of the fixtures as today's five: F1, F3, F4, F5 and F6, tiers 1 to 5. */
const FIXTURE_BANK: Puzzle[] = [
  { id: 101, tier: 1, verdict: 'stops', program: F.F1 },
  { id: 103, tier: 2, verdict: 'circle', program: F.F3 },
  { id: 104, tier: 3, verdict: 'grows', program: F.F4 },
  { id: 105, tier: 4, verdict: 'grows', program: F.F5 },
  { id: 106, tier: 5, verdict: 'stops', program: F.F6 },
];

beforeEach(() => localStorage.clear());

describe('AC-6 the first visit', () => {
  it('shows the heading, the line, today\'s first program and the two buttons, and no dialog or sign-in', () => {
    start();
    expect(text('h1')).toBe('Will it stop?');
    expect(text('.intro')).toBe('Read the little program. Bet whether it ever stops. What is this?');
    // CR-11: the line links to the About page; nothing else is added to the screen.
    expect($('.intro a')!.getAttribute('href')).toBe('#/about');
    expect($$('.intro')).toHaveLength(1);
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect($$('.program li').map((li) => li.textContent)).toEqual(['Start: red 13.', 'Stop when red is even.', 'Otherwise: take 4 from red.']);
    expect(text('.note')).toBe('Before each turn, check the stop rule. Each turn, do the first line that fits.');
    expect(text('.words summary')).toBe('What do these words mean?');
    expect($$('.sides button').map((b) => b.textContent)).toEqual(['It stops', 'It never stops']);
    expect(document.querySelector('dialog, [role="dialog"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/sign in/i);
    expect(text('.jars')).toBe('red 13');
  });

  it('the served HTML already has the heading and the line before the script runs', () => {
    expect(body).toContain('<h1>Will it stop?</h1>');
    expect(body).toContain('<p class="intro">Read the little program. Bet whether it ever stops. <a href="#/about" class="intro-about">What is this?</a></p>');
  });
});

describe('AC-7 chips', () => {
  it('starts with 100, the stake 10 preselected, and moves the balance by the stake', () => {
    start({ bank: FIXTURE_BANK });
    expect(text('.balance')).toBe('100');
    expect($<HTMLInputElement>('input[value="10"]').checked).toBe(true);
    bet('It stops', 50); // F1 stops: right
    expect(text('.balance')).toBe('150');
    expect(text('.chips-won')).toBe('You won 50 chips.');
    button('Next program').click();
    expect(text('.balance')).toBe('150');
    bet('It stops', 25); // F3 goes round: wrong
    expect(text('.chips-won')).toBe('You lost 25 chips.');
    expect(text('.balance')).toBe('125');
  });

  it('a stake above the balance is disabled, and the house lends 10 when the balance is under 10', () => {
    start({ bank: FIXTURE_BANK });
    bet('It never stops', 50); // F1 stops: wrong, 50
    button('Next program').click();
    expect($<HTMLInputElement>('input[value="50"]').disabled).toBe(false);
    bet('It stops', 50); // F3: wrong, 0
    // R1a.1-1: the result shows what the bet left, 0, and no loan yet.
    expect(text('.chips-won')).toBe('You lost 50 chips.');
    expect(text('.balance')).toBe('0');
    expect(document.querySelector('.loan')).toBeNull();
    button('Next program').click();
    expect(text('.balance')).toBe('10');
    expect(text('.loan')).toBe('The house lends you 10 chips.');
    expect($<HTMLInputElement>('input[value="25"]').disabled).toBe(true);
    expect($<HTMLInputElement>('input[value="50"]').disabled).toBe(true);
    expect($<HTMLInputElement>('input[value="10"]').checked).toBe(true);
    bet('It never stops'); // F4 grows: right, 10
    expect(text('.balance')).toBe('20');
    expect(document.querySelector('.loan')).toBeNull();
    button('Next program').click();
    expect($<HTMLInputElement>('input[value="25"]').disabled).toBe(true);
    expect(document.querySelector('.loan')).toBeNull();
  });

  /** The fixture bank's verdicts in set order: F1 stops, F3 circle, F4 grows, F5 grows, F6 stops. */
  const STOPS = [true, false, false, false, true];
  const sideFor = (i: number, right: boolean) => ((STOPS[i] === right ? 'It stops' : 'It never stops') as 'It stops' | 'It never stops');

  it.each(CHIP_CASES.map((c) => [c.name, c] as const))('R1a.1-6, the chips table on the page: %s', (_, c) => {
    start({ bank: FIXTURE_BANK });
    c.bets.forEach(([stake, right], i) => {
      expect(text('.balance'), `before bet ${i + 1}`).toBe(String(c.before[i]));
      expect(document.querySelector('.loan') !== null, `loan before bet ${i + 1}`).toBe(c.loaned[i]);
      bet(sideFor(i, right), stake);
      expect(text('.result h3')).toBe(right ? 'You were right' : 'You were wrong');
      expect(text('.balance'), `with result ${i + 1}`).toBe(String(c.afterEach[i]));
      expect(document.querySelector('.loan'), `no loan with result ${i + 1}`).toBeNull();
      if (i < 4) button('Next program').click();
    });
    if (c.bets.length === 5) {
      // The fifth result and the day card under it give the same balance.
      expect(text('.day-chips')).toBe(`Chips: ${c.after}`);
      expect(text('.balance')).toBe(String(c.after));
    } else {
      expect(text('.balance')).toBe(String(c.before[c.bets.length]));
      expect(document.querySelector('.loan') !== null).toBe(c.loaned[c.bets.length]);
    }
  });

  it('a stake chosen and then made too big by a loss falls back to 10', () => {
    const { app } = start({ bank: FIXTURE_BANK });
    bet('It stops', 50); // right: 150
    button('Next program').click();
    chooseStake(50);
    bet('It stops'); // wrong: 100
    expect(app.record()!.bets.map((b) => b.stake)).toEqual([50, 50]);
    button('Next program').click();
    expect($<HTMLInputElement>('input[value="10"]').checked).toBe(true);
  });
});

describe('AC-11 the result on F1, F3, F4 and F5', () => {
  const results: string[][] = [];
  it('plays the four and reads each result', () => {
    start({ bank: FIXTURE_BANK });
    for (const side of ['It stops', 'It never stops', 'It stops', 'It never stops'] as const) {
      bet(side);
      results.push([text('.result h3'), text('.chips-won'), ...$$('.proof p').map((p) => p.textContent!)]);
      button('Next program').click();
    }
    expect(results[0]).toEqual(['You were right', 'You won 10 chips.', 'It stopped after 4 turns.']);
    expect(results[1]).toEqual([
      'You were right',
      'You won 10 chips.',
      'After turn 5 the jars are exactly as they were at the start. The same jars always lead to the same next turn, so it goes round for ever.',
    ]);
    expect(results[2]).toEqual([
      'You were wrong',
      'You lost 10 chips.',
      'Red is always odd.',
      'It is true at the start (red is 1), and whichever line runs keeps it true: check each one. A line runs only when no line above it fits.',
      'It stops only when red is 8, so it can never stop.',
      'Every turn, red gets bigger, so it never comes back to an old position.',
    ]);
    expect(results[3]).toEqual([
      'You were right',
      'You won 10 chips.',
      'Red is never less than 3.',
      'It is true at the start (red is 3), and whichever line runs keeps it true: check each one. A line runs only when no line above it fits.',
      'It stops only when red is 0, so it can never stop.',
      'Count each red as 4 and each blue as 1: that total gets bigger every turn, so it never comes back to an old position.',
    ]);
  });

  it('after the bet the stake and the side buttons are gone, and focus is on the result heading', () => {
    start({ bank: FIXTURE_BANK });
    bet('It stops');
    expect(document.querySelector('.sides')).toBeNull();
    expect(document.querySelector('.stake')).toBeNull();
    expect(document.activeElement).toBe($('.result h3'));
  });
});

describe('AC-14 today\'s five and the day card', () => {
  it('"Next program" shows the next one with "2 of 5" and so on; after the fifth, the day card', () => {
    const { app } = start();
    const seen: string[] = [];
    // Day 1 is puzzles 1, 4, 7, 10 and 13: stops, never, stops, never, stops.
    const sides = ['It stops', 'It stops', 'It stops', 'It never stops', 'It never stops'] as const;
    sides.forEach((side, i) => {
      seen.push(text('#program-heading'));
      bet(side);
      if (i < 4) {
        button('Next program').click();
        expect(document.activeElement).toBe($('#program-heading'));
      }
    });
    expect(seen).toEqual(['Program 1 of 5', 'Program 2 of 5', 'Program 3 of 5', 'Program 4 of 5', 'Program 5 of 5']);
    expect(app.record()!.ids).toEqual([1, 4, 7, 10, 13]);
    // The fifth result stays, with no "Next program", and the day card shows under it.
    expect($$('.result')).toHaveLength(1);
    expect(button('Next program')).toBeUndefined();
    expect(text('.day-card h2')).toBe("Today's five");
    expect(text('.day-chips')).toBe('Chips: 110');
    expect(text('.day-right')).toBe('3 of 5 right');
    expect(text('.marks')).toBe('\u25A0\u25A1\u25A0\u25A0\u25A1');
    expect($('.marks').getAttribute('aria-label')).toBe('right, wrong, right, right, wrong');
    expect($$('.day-lines button').map((b) => b.textContent)).toEqual([
      'Program 1: you said "It stops", right, +10',
      'Program 2: you said "It stops", wrong, -10',
      'Program 3: you said "It stops", right, +10',
      'Program 4: you said "It never stops", right, +10',
      'Program 5: you said "It never stops", wrong, -10',
    ]);
  });

  it('each line of the day card reopens its result, and "Back to the day card" returns', () => {
    start({ bank: FIXTURE_BANK });
    for (let i = 0; i < 5; i++) {
      bet('It stops');
      if (i < 4) button('Next program').click();
    }
    $$('.day-lines button')[2].click();
    expect(text('#program-heading')).toBe('Program 3 of 5');
    expect($$('.program li')[0].textContent).toBe('Start: red 1.');
    expect(text('.result h3')).toBe('You were wrong');
    expect(document.querySelector('.day-card')).toBeNull();
    expect(document.querySelector('.sides')).toBeNull();
    button('Back to the day card').click();
    expect(document.querySelector('.result')).toBeNull();
    expect(text('.day-right')).toBe('2 of 5 right');
    expect(document.activeElement).toBe($('#day-heading'));
  });
});

describe('the day record in the browser', () => {
  it('each bet is stored as it is placed, with its owner; a new page resumes where the player was', () => {
    const store = memory();
    start({ bank: FIXTURE_BANK, store });
    bet('It stops', 25);
    const saved = JSON.parse(store.map.get(DAY_KEY)!);
    expect(saved).toMatchObject({ v: 1, owner: 'guest', day: 1, ids: [101, 103, 104, 105, 106], at: 0 });
    expect(saved.bets).toEqual([{ id: 101, side: 'stops', stake: 25, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 25, at: new Date(NOON).toISOString() }]);
    // A new page on the same day shows the result of the bet, not the side buttons, and the chips of one bet.
    start({ bank: FIXTURE_BANK, store });
    expect(text('.result h3')).toBe('You were right');
    expect(text('.balance')).toBe('125');
    button('Next program').click();
    start({ bank: FIXTURE_BANK, store });
    expect(text('#program-heading')).toBe('Program 2 of 5');
    expect(document.querySelector('.sides')).not.toBeNull();
  });

  it('a finished day opens on its day card', () => {
    const store = memory();
    start({ bank: FIXTURE_BANK, store });
    for (let i = 0; i < 5; i++) {
      bet('It never stops');
      if (i < 4) button('Next program').click();
    }
    start({ bank: FIXTURE_BANK, store });
    expect(document.querySelector('.result')).toBeNull();
    expect(text('.day-right')).toBe('3 of 5 right');
  });

  it('the next day starts a fresh set', () => {
    const store = memory();
    start({ store });
    bet('It stops');
    start({ store, now: () => NOON + 86_400_000 });
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(JSON.parse(store.map.get(DAY_KEY)!)).toMatchObject({ day: 2, ids: [2, 5, 8, 11, 14], bets: [] });
  });

  it.each([
    ['not JSON', '{'],
    ['another owner', JSON.stringify({ v: 1, owner: 'x', day: 1, ids: [1, 4, 7, 10, 13], bets: [], at: 0 })],
    ['a bet on the wrong id', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 4, side: 'stops', stake: 10, correct: true, chipsDelta: 10, at: '' }], at: 1 })],
    ['a place past the bets', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [], at: 2 })],
    ['four ids', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10], bets: [], at: 0 })],
    ['a side that does not exist', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 1, side: 'maybe', stake: 10, correct: true, chipsDelta: 10, at: '' }], at: 1 })],
    // R1a.1-3: a place before the first program, and other forms of a bad place.
    ['a place of -1 with no bets', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [], at: -1 })],
    ['a place of 1.5', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 1, side: 'stops', stake: 10, correct: true, chipsDelta: 10, at: '' }], at: 1.5 })],
    ['a place of "0"', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [], at: '0' })],
    ['no place', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [] })],
    ['a place two behind the bets', JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 1, side: 'stops', stake: 10, correct: true, chipsDelta: 10, at: '' }, { id: 4, side: 'stops', stake: 10, correct: false, chipsDelta: -10, at: '' }], at: 0 })],
  ])('an unreadable stored record (%s) is replaced by a fresh day', (_, value) => {
    const store = memory();
    store.map.set(DAY_KEY, value);
    start({ store });
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(JSON.parse(store.map.get(DAY_KEY)!)).toMatchObject({ owner: 'guest', bets: [] });
  });

  it('with localStorage blocked, the whole set plays in memory and nothing throws', () => {
    const blocked = browserStore(() => {
      throw new Error('SecurityError');
    });
    start({ store: blocked });
    for (let i = 0; i < 5; i++) {
      bet('It stops');
      if (i < 4) button('Next program').click();
    }
    expect(text('.day-right')).toMatch(/of 5 right/);
  });

  it('browserStore uses localStorage when it works, and keeps a copy when writing fails', () => {
    const s = browserStore();
    s.set('wis.x', '1');
    expect(localStorage.getItem('wis.x')).toBe('1');
    expect(s.get('wis.x')).toBe('1');
    const full = browserStore(() => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceeded'); } }) as unknown as Storage);
    full.set('wis.y', '2');
    expect(full.get('wis.y')).toBe('2');
    expect(full.get('wis.z')).toBeNull();
  });

  it('the default store is the page\'s localStorage', () => {
    document.body.innerHTML = body;
    mountApp(document.getElementById('app')!, { now: () => NOON, reducedMotion: () => true });
    expect(JSON.parse(localStorage.getItem(DAY_KEY)!)).toMatchObject({ day: 1, ids: [1, 4, 7, 10, 13] });
  });
});

describe("the error state: today's programs could not be read", () => {
  it('a stored place of 0 and of 1 with one bet, as milestone 1a wrote them, are both read (the nearest good records)', () => {
    for (const at of [0, 1]) {
      const store = memory();
      store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 13], bets: [{ id: 1, side: 'stops', stake: 25, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 25, at: '' }], at }));
      start({ store });
      expect(text('#program-heading')).toBe(`Program ${at + 1} of 5`);
      expect(text('.balance')).toBe('125');
    }
  });

  it.each([
    ['a bank that is not well formed', { bank: [{ id: 1 }] }],
    ['a bank missing a tier', { bank: FIXTURE_BANK.slice(0, 4) }],
  ])('%s', (_, opts) => {
    const { app } = start(opts as AppOptions);
    expect(text('.error')).toBe("Today's programs could not be read. Reload the page.");
    expect(document.querySelector('.sides')).toBeNull();
    expect(app.record()).toBeNull();
  });

  it('R1a.1-3: a day already begun whose puzzle is no longer in the bank starts again from the bank (D-8)', () => {
    const store = memory();
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 999], bets: [], at: 0 }));
    start({ store });
    expect(document.querySelector('.error')).toBeNull();
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(JSON.parse(store.map.get(DAY_KEY)!)).toMatchObject({ day: 1, ids: [1, 4, 7, 10, 13], bets: [] });
    // A reload now opens the day as usual.
    start({ store });
    expect($$('.sides button')).toHaveLength(2);
  });

  it('R1a.1-3: anything the page fails to draw shows the read error, not an empty page', () => {
    let armed = false;
    const bank = FIXTURE_BANK.map((p) => ({ ...p }));
    Object.defineProperty(bank[1], 'program', {
      get() {
        if (armed) throw new Error('broken');
        return F.F3;
      },
    });
    start({ bank });
    bet('It stops');
    armed = true;
    button('Next program').click();
    expect(text('.error')).toBe("Today's programs could not be read. Reload the page.");
  });

  it('without a <main id="main">, the page makes one', () => {
    document.body.innerHTML = '<div id="app"></div>';
    mountApp(document.getElementById('app')!, { now: () => NOON, store: memory() });
    expect(document.querySelector('#app > main#main .sides')).not.toBeNull();
  });
});

describe('R1a.1-2 two tabs on one day record', () => {
  /** Two tabs of the page: two roots in one document, two apps on one shared store, as two tabs share localStorage. */
  function twoTabs(store = memory()) {
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div><div id="tab-b"><main id="main"></main></div>';
    const roots = { a: document.getElementById('tab-a')!, b: document.getElementById('tab-b')! };
    const o = { now: () => NOON, store, bank: FIXTURE_BANK, reducedMotion: () => true };
    const apps = { a: mountApp(roots.a, o), b: mountApp(roots.b, o) };
    const tab = (k: 'a' | 'b') => ({
      text: (sel: string) => roots[k].querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      button: (name: string) => [...roots[k].querySelectorAll('button')].find((b) => b.textContent === name),
      /** A side tap, then "Just run it" when the bonus step shows. */
      bet: (side: string) => {
        [...roots[k].querySelectorAll('button')].find((b) => b.textContent === side)!.click();
        [...roots[k].querySelectorAll('button')].find((b) => b.textContent === 'Just run it')?.click();
      },
      stake: (v: number) => {
        const r = roots[k].querySelector<HTMLInputElement>(`input[name="stake"][value="${v}"]`)!;
        r.checked = true;
        r.dispatchEvent(new Event('change'));
      },
    });
    return { store, apps, a: tab('a'), b: tab('b'), stop: () => (apps.a.stop(), apps.b.stop()) };
  }
  const stored = (store: ReturnType<typeof memory>) => JSON.parse(store.map.get(DAY_KEY)!);

  it("a tab that fell behind takes no second bet on a program, keeps the other tab's bets, and shows that program's result", () => {
    const t = twoTabs();
    // Tab A plays three programs (no storage event reaches B: the case where it was missed).
    for (let i = 0; i < 3; i++) {
      t.a.bet('It stops');
      t.a.button('Next program')!.click();
    }
    expect(stored(t.store).bets).toHaveLength(3);
    // Tab B still shows program 1 and bets the other side.
    expect(t.b.text('#program-heading')).toBe('Program 1 of 5');
    t.b.bet('It never stops');
    const after = stored(t.store);
    expect(after.bets.map((b: { side: string }) => b.side)).toEqual(['stops', 'stops', 'stops']);
    expect(after.at).toBe(3);
    expect(t.b.text('#program-heading')).toBe('Program 1 of 5');
    expect(t.b.text('.result h3')).toBe('You were right');
    expect(t.b.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.b.button('It stops')).toBeUndefined();
    // "Next program" takes B to where the day is, without writing.
    t.b.button('Next program')!.click();
    expect(t.b.text('#program-heading')).toBe('Program 4 of 5');
    expect(t.b.text('.notice')).toBeNull();
    expect(stored(t.store)).toEqual(after);
    // B then bets program 4: its own bet is the newest, so it is written after A's three.
    t.b.bet('It never stops');
    expect(stored(t.store).bets.map((b: { id: number }) => b.id)).toEqual([101, 103, 104, 105]);
    t.stop();
  });

  it('a tab whose own bet is the newest still writes it, and the other tab follows (the nearest case the old code got right)', () => {
    const t = twoTabs();
    t.a.bet('It stops');
    expect(stored(t.store).bets).toHaveLength(1);
    // B has not seen it; B's "Next program" is not offered (no bet in B), and a bet in B is refused as above.
    t.b.bet('It stops');
    expect(stored(t.store).bets).toHaveLength(1);
    expect(t.b.text('.result h3')).toBe('You were right');
    // B is on program 1 with its result (A has not moved on); "Next program" in B moves the day and is written.
    t.b.button('Next program')!.click();
    expect(stored(t.store).at).toBe(1);
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    t.stop();
  });

  it('a "Next program" in a tab that fell behind goes to where the day is, without writing', () => {
    const t = twoTabs();
    t.a.bet('It stops');
    t.b.bet('It stops'); // B adopts A's bet on program 1
    t.a.button('Next program')!.click();
    t.a.bet('It never stops'); // A bets program 2
    const before = stored(t.store);
    t.b.button('Next program')!.click();
    expect(stored(t.store)).toEqual(before);
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.text('.result h3')).toBe('You were right');
    t.stop();
  });

  it('a storage event for the day record redraws the other tab at once; another key changes nothing', () => {
    const t = twoTabs();
    t.a.bet('It stops');
    t.a.button('Next program')!.click();
    window.dispatchEvent(new StorageEvent('storage', { key: 'hw-theme' }));
    expect(t.b.text('#program-heading')).toBe('Program 1 of 5');
    expect(t.b.button('It stops')).toBeDefined();
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    expect(t.b.text('.balance')).toBe('110');
    // A cleared storage (key null) with nothing newer stored changes nothing either.
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(t.b.text('#program-heading')).toBe('Program 2 of 5');
    // A page restored from the back-forward cache reads the record again; a fresh page show does not need to.
    t.a.bet('It stops');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    expect(t.b.text('.result h3')).toBeNull();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    expect(t.b.text('.result h3')).toBe('You were wrong');
    t.stop();
  });

  it('the fifth program bet in another tab: the late tab shows that result and the day card under it', () => {
    const t = twoTabs();
    for (let i = 0; i < 4; i++) {
      t.a.bet('It stops');
      t.a.button('Next program')!.click();
    }
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    expect(t.b.text('#program-heading')).toBe('Program 5 of 5');
    t.a.bet('It stops'); // A's fifth bet, which B misses
    t.b.bet('It never stops');
    expect(stored(t.store).bets).toHaveLength(5);
    expect(stored(t.store).bets[4].side).toBe('stops');
    expect(t.b.text('.notice')).toBe('This program was already bet in another tab of this page.');
    expect(t.b.text('.day-right')).toBe(t.a.text('.day-right'));
    t.stop();
  });

  it('with storage blocked, each tab keeps its own day in memory', () => {
    const blocked = () => browserStore(() => {
      throw new Error('SecurityError');
    });
    document.body.innerHTML = '<div id="tab-a"><main id="main"></main></div>';
    const a = mountApp(document.getElementById('tab-a')!, { now: () => NOON, store: blocked(), bank: FIXTURE_BANK, reducedMotion: () => true });
    button('It stops').click();
    window.dispatchEvent(new StorageEvent('storage', { key: DAY_KEY }));
    expect(a.record()!.bets).toHaveLength(1);
    a.stop();
  });
});
