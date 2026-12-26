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
  const app = mountApp(document.getElementById('app')!, { now: () => NOON, store, ...opts });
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
const bet = (side: 'It stops' | 'It never stops', stake?: number) => {
  if (stake) chooseStake(stake);
  button(side).click();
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
    expect(text('.intro')).toBe('Read the little program. Bet whether it ever stops.');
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
    expect(body).toContain('<p class="intro">Read the little program. Bet whether it ever stops.</p>');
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
    mountApp(document.getElementById('app')!, { now: () => NOON });
    expect(JSON.parse(localStorage.getItem(DAY_KEY)!)).toMatchObject({ day: 1, ids: [1, 4, 7, 10, 13] });
  });
});

describe("the error state: today's programs could not be read", () => {
  it.each([
    ['a bank that is not well formed', { bank: [{ id: 1 }] }],
    ['a bank missing a tier', { bank: FIXTURE_BANK.slice(0, 4) }],
  ])('%s', (_, opts) => {
    const { app } = start(opts as AppOptions);
    expect(text('.error')).toBe("Today's programs could not be read. Reload the page.");
    expect(document.querySelector('.sides')).toBeNull();
    expect(app.record()).toBeNull();
  });

  it('a day already begun whose puzzle is no longer in the bank', () => {
    const store = memory();
    store.map.set(DAY_KEY, JSON.stringify({ v: 1, owner: 'guest', day: 1, ids: [1, 4, 7, 10, 999], bets: [], at: 0 }));
    start({ store });
    expect(text('.error')).toBe("Today's programs could not be read. Reload the page.");
  });

  it('without a <main id="main">, the page makes one', () => {
    document.body.innerHTML = '<div id="app"></div>';
    mountApp(document.getElementById('app')!, { now: () => NOON, store: memory() });
    expect(document.querySelector('#app > main#main .sides')).not.toBeNull();
  });
});
