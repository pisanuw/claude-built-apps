// @vitest-environment jsdom
/**
 * Milestone 3 under jsdom: AC-30 ("More programs"), AC-31 ("Send this program to a friend" and `#/p/<id>`), AC-32
 * (`#/why`), AC-33 (`#/nobody`), and the routes and menu. e2e/m3.spec.ts plays the same in a real browser.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank, type Puzzle } from '../src/core/bank';
import { moreOrder, todaysFive } from '../src/core/day';
import { SAID_KEY, type Crowd } from '../src/lib/crowd';
import type { KV } from '../src/lib/day-store';
import { MORE_KEY, readMore, streakOf, type MoreRecord } from '../src/lib/more-store';
import { mountApp, routeOf, type AppOptions } from '../src/ui/app';
import { collatz, startOf } from '../src/ui/nobody';
import type { Schedule } from '../src/ui/run';
import hand from '../src/gen/bank-hand.json';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const bank = loadBank();
const HAND = hand as Puzzle[];
const DAY1 = () => Date.parse('2026-12-26T12:00:00Z');
const noClock: Schedule = () => () => undefined;
const flush = () => new Promise((r) => setTimeout(r, 0));

const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v) };
};
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const text = (sel: string) => $(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name);
const press = (name: string) => button(name)!.click();
const storedMore = (s: KV): MoreRecord => JSON.parse(s.get(MORE_KEY)!);
const firstLine = (id: number) => `Start: ${(bank.find((p) => p.id === id) ?? HAND.find((p) => p.id === id))!.program.start.map((v, i) => `${['red', 'blue', 'gold'][i]} ${v}`).join(', ')}.`;

/** Goes to a route as a link would (no reload). */
function go(hash: string) {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

function start(opts: AppOptions = {}, hash = '#/') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = body;
  const store = (opts.store as ReturnType<typeof memory>) ?? memory();
  const app = mountApp(document.getElementById('app')!, { now: DAY1, clock: noClock, store, reducedMotion: () => true, ...opts });
  return { app, store };
}

beforeEach(() => {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = '';
});

describe('routes and the menu', () => {
  it.each([
    ['', 'today'],
    ['#/', 'today'],
    ['#/more', 'more'],
    ['#/why', 'why'],
    ['#/nobody', 'nobody'],
    ['#/stats', 'stats'],
    ['#/privacy', 'privacy'],
    ['#/admin', 'admin'],
    ['#/statsx', 'today'],
    ['#/morex', 'today'],
  ])('%j is %s', (hash, name) => expect(routeOf(hash).name).toBe(name));

  it('#/p/<id> keeps what follows as the id, even when it is not a number', () => {
    expect(routeOf('#/p/72')).toEqual({ name: 'p', id: '72' });
    expect(routeOf('#/p/x')).toEqual({ name: 'p', id: 'x' });
  });

  it('the menu lists Today, More programs, Make your own (milestone 4), The one nobody knows, Why?, My record and Privacy (milestone 5), and marks the route shown', () => {
    const { app } = start();
    const links = [...document.querySelectorAll<HTMLAnchorElement>('.menu a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Today', '#/'],
      ['More programs', '#/more'],
      ['Make your own', '#/make'],
      ['The one nobody knows', '#/nobody'],
      ['Why?', '#/why'],
      ['My record', '#/stats'],
      ['Privacy', '#/privacy'],
    ]);
    const current = () => [...document.querySelectorAll('.menu a[aria-current="page"]')].map((a) => a.textContent);
    expect(current()).toEqual(['Today']);
    go('#/more');
    expect(current()).toEqual(['More programs']);
    expect(document.activeElement).toBe($('#program-heading'));
    go('#/why');
    expect(current()).toEqual(['Why?']);
    expect(document.activeElement).toBe($('#why-heading'));
    go('#/stats');
    expect(current()).toEqual(['My record']);
    go('#/privacy');
    expect(current()).toEqual(['Privacy']);
    go('#/admin');
    expect(current()).toEqual([]);
    go('#/p/72');
    expect(current()).toEqual([]);
    go('#/');
    expect(current()).toEqual(['Today']);
    expect(text('#program-heading')).toBe('Program 1 of 5');
    app.stop();
  });

  it('the day card links to "More programs" and "The one nobody knows"', () => {
    const { app } = start();
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    expect([...document.querySelectorAll<HTMLAnchorElement>('.day-card .day-more a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['More programs', '#/more'],
      ['The one nobody knows', '#/nobody'],
    ]);
    app.stop();
  });

  it('leaving Today in the middle of a run ends the run; the settled bet\'s result is there on the way back', () => {
    const jobs: (() => void)[] = [];
    const { app } = start({ reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) });
    press('It stops');
    press('Just run it');
    expect($('.run')).not.toBeNull();
    go('#/why');
    go('#/');
    expect(text('.result h3')).toBe('You were right');
    app.stop();
  });
});

describe('AC-30 "More programs"', () => {
  it('the order: longest until it next comes up first, same day in tier order; tomorrow\'s last; never today\'s', () => {
    const order = moreOrder(bank, 1).map((p) => p.id);
    expect(order).toHaveLength(295);
    // Day 60's set (position 59) is the longest wait from day 1; day 2's set is tomorrow, last.
    expect(order.slice(0, 5)).toEqual([72, 129, 186, 243, 300]);
    expect(order.slice(-5)).toEqual([2, 5, 8, 11, 14]);
    for (const id of todaysFive(bank, 1).map((p) => p.id)) expect(order).not.toContain(id);
    // On day 2, day 1's set has the longest wait.
    expect(moreOrder(bank, 2).slice(0, 5).map((p) => p.id)).toEqual([1, 4, 7, 10, 13]);
    // A bank of three a tier: positions 2, then 1.
    expect(moreOrder(HAND, 1).map((p) => p.id)).toEqual([3, 6, 9, 12, 15, 2, 5, 8, 11, 14]);
  });

  it('one program at a time, no chips, no stake and no bonus; the streak counts right calls and a wrong one resets it', () => {
    const { app, store } = start({}, '#/more');
    expect(text('#program-heading')).toBe('More programs');
    expect(text('.streak')).toBe('Right calls in a row: 0');
    expect(text('.card li')).toBe(firstLine(72));
    expect($('.balance')).toBeNull();
    expect($('input[name="stake"]')).toBeNull();
    const right = bank.find((p) => p.id === 72)!.verdict === 'stops' ? 'It stops' : 'It never stops';
    press(right);
    expect($('.bonus')).toBeNull();
    expect(text('.result h3')).toBe('You were right');
    expect(document.activeElement).toBe($('.result h3'));
    expect(text('.streak')).toBe('Right calls in a row: 1');
    expect(text('.proof')).not.toBeNull();
    expect(button('Send this program to a friend')).toBeDefined();
    expect($('.crowd')).not.toBeNull();
    press('Next program');
    expect(text('.card li')).toBe(firstLine(129));
    expect(document.activeElement).toBe($('#program-heading'));
    const wrong = bank.find((p) => p.id === 129)!.verdict === 'stops' ? 'It never stops' : 'It stops';
    press(wrong);
    expect(text('.result h3')).toBe('You were wrong');
    expect(text('.streak')).toBe('Right calls in a row: 0');
    expect(storedMore(store).played.map((b) => [b.id, b.correct])).toEqual([
      [72, true],
      [129, false],
    ]);
    app.stop();
  });

  it('programs already played are not offered again, also after a reload; today\'s five never are', () => {
    const store = memory();
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 72, side: 'stops', correct: true, at: '' }] }));
    const { app } = start({ store }, '#/more');
    expect(text('.card li')).toBe(firstLine(129));
    expect(text('.streak')).toBe('Right calls in a row: 1');
    app.stop();
  });

  it('when none is left: "You have played them all. A new five comes tomorrow." and a way to today\'s set', () => {
    const { app, store } = start({ bank: HAND }, '#/more');
    for (let k = 0; k < 10; k++) {
      press('It stops');
      press('Next program');
    }
    expect(text('.more-done')).toBe('You have played them all. A new five comes tomorrow.');
    expect($('.more a.button-link')!.getAttribute('href')).toBe('#/');
    expect(storedMore(store).played.map((b) => b.id)).toEqual([3, 6, 9, 12, 15, 2, 5, 8, 11, 14]);
    app.stop();
  });

  it('a program another tab has bet meanwhile shows that result, with no second bet', () => {
    const { app, store } = start({}, '#/more');
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 72, side: 'forever', correct: false, at: 'x' }] }));
    press('It stops');
    expect(storedMore(store).played).toEqual([{ id: 72, side: 'forever', correct: false, at: 'x' }]);
    expect(text('.result h3')).toBe('You were wrong');
    app.stop();
  });

  it('another tab\'s bet on the program shown: its result here, with the notice, until "Next program" (acceptance/m3.md, observation 2)', () => {
    const { app, store } = start({}, '#/more');
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 72, side: 'stops', correct: true, at: 'x' }] }));
    window.dispatchEvent(new StorageEvent('storage', { key: MORE_KEY }));
    expect(text('.card li')).toBe(firstLine(72));
    expect(text('.more .notice')).toBe('This program was already bet in another tab of this page.');
    expect(text('.result-heading')).toBe('You were right');
    expect(text('.streak')).toBe('Right calls in a row: 1');
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    press('Next program');
    expect(text('.card li')).toBe(firstLine(129));
    expect($('.more .notice')).toBeNull();
    // Nearest case: another tab's bet on a program this tab does not show changes nothing here.
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 72, side: 'stops', correct: true, at: 'x' }, { id: 300, side: 'stops', correct: false, at: 'y' }] }));
    window.dispatchEvent(new StorageEvent('storage', { key: MORE_KEY }));
    expect(text('.card li')).toBe(firstLine(129));
    expect($('.more .notice')).toBeNull();
    expect(text('.streak')).toBe('Right calls in a row: 0');
    app.stop();
  });

  it('a stopped page no longer follows the route or another tab\'s More bets', () => {
    const { app, store } = start({}, '#/more');
    app.stop();
    go('#/why');
    expect($('#why-heading')).toBeNull();
    expect(text('#program-heading')).toBe('More programs');
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 72, side: 'stops', correct: true, at: 'x' }] }));
    window.dispatchEvent(new StorageEvent('storage', { key: MORE_KEY }));
    expect(text('.card li')).toBe(firstLine(72));
  });

  it('with motion: the run ("You said it stops."), "Skip to the result", and the jars after the run', () => {
    const jobs: (() => void)[] = [];
    const { app } = start({ reducedMotion: () => false, schedule: (fn) => (jobs.push(fn), () => undefined) }, '#/more');
    press('It stops');
    expect(text('#run-heading')).toBe('You said it stops.');
    expect(document.activeElement).toBe($('#run-heading'));
    jobs.shift()!();
    press('Skip to the result');
    expect(text('.result h3')).not.toBeNull();
    expect($('.jars')!.getAttribute('aria-label')).toBe('The jars after the run');
    app.stop();
  });

  it('"Show the first turn" and "Check it yourself" work here too', () => {
    const { app } = start({}, '#/more');
    press('Show the first turn');
    expect($('.first-turn')).not.toBeNull();
    press('It stops');
    press('Check it yourself');
    expect($('.check')).not.toBeNull();
    expect($('label[for="check-m72-turn"]')).not.toBeNull();
    app.stop();
  });

  it('a More bet is counted in the crowd once, at the bet (the mark first)', async () => {
    const calls: string[] = [];
    const crowd: Crowd = { record: async (id, side) => (calls.push(`record_bet ${id} ${side}`), { stops: 3, forever: 2 }), tally: async (id) => (calls.push(`puzzle_tally ${id}`), { stops: 3, forever: 2 }) };
    const writes: string[] = [];
    const base = memory();
    const store: KV = { get: base.get, set: (k, v) => (writes.push(k), base.set(k, v)) };
    const { app } = start({ crowd, store }, '#/more');
    writes.length = 0;
    press('It never stops');
    // The mark and the call marked as out (R3.1-3), then the bet.
    expect(writes).toEqual(['wis.counted', SAID_KEY, MORE_KEY]);
    await flush();
    expect(calls).toEqual(['record_bet 72 forever']);
    expect(text('.crowd')).toBe('You are among the first to bet on this one.');
    app.stop();
  });

  it('readMore: a malformed record is empty; a malformed bet, or a second bet on one program, is dropped; streakOf', () => {
    const store = memory();
    expect(readMore(store).played).toEqual([]);
    for (const bad of ['{x', 'null', '{"v":2,"owner":"guest","played":[]}', '{"v":1,"owner":"x","played":[]}', '{"v":1,"owner":"guest","played":{}}']) {
      store.set(MORE_KEY, bad);
      expect(readMore(store).played, bad).toEqual([]);
    }
    const ok = { id: 5, side: 'stops', correct: true, at: '' };
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [ok, { ...ok, correct: false }, { id: 'x' }, null, { ...ok, id: 6, side: 'up' }, { ...ok, id: 7, correct: false }, { ...ok, id: 8 }] }));
    const r = readMore(store);
    expect(r.played.map((b) => b.id)).toEqual([5, 7, 8]);
    expect(streakOf(r)).toBe(1);
    expect(streakOf({ v: 1, owner: 'guest', played: [] })).toBe(0);
  });
});

describe('AC-31 "Send this program to a friend" and #/p/<id>', () => {
  it('under a result of today\'s program: the link #/p/<id> to the clipboard, with "Copied"', async () => {
    const copied: string[] = [];
    const { app } = start({ nav: { clipboard: { writeText: async (t) => void copied.push(t) } } });
    press('It stops');
    press('Just run it');
    press('Send this program to a friend');
    await flush();
    expect(copied).toEqual(['https://will-it-stop.hintwise.org/#/p/1']);
    expect(text('.send-status')).toBe('Copied');
    app.stop();
  });

  it('with a share sheet, the sheet gets the link as its url', async () => {
    const shared: unknown[] = [];
    const { app } = start({ nav: { share: async (d) => void shared.push(d), canShare: () => true } }, '#/more');
    press('It stops');
    press('Send this program to a friend');
    await flush();
    expect(shared).toEqual([{ url: 'https://will-it-stop.hintwise.org/#/p/72' }]);
    app.stop();
  });

  it('a clipboard that fails shows the link to copy by hand, saying the link could not be copied (R3.1-5 (a)); the score\'s sentence stays the score\'s', async () => {
    const nav = { clipboard: { writeText: () => Promise.reject(new Error('denied')) } };
    const { app } = start({ nav });
    press('It stops');
    press('Just run it');
    press('Send this program to a friend');
    await flush();
    await flush();
    expect(text('.send-status')).toBe('The link could not be copied. Here it is to copy yourself:');
    expect(text('.send-text')).toBe('https://will-it-stop.hintwise.org/#/p/1');
    app.stop();
    // With no clipboard at all, the same; and the day card's "Share my score" still names the score.
    const second = start({ nav: {} });
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    press('Send this program to a friend');
    press('Share my score');
    await flush();
    expect(text('.send-status')).toBe('The link could not be copied. Here it is to copy yourself:');
    expect(text('.share-status')).toBe('The score could not be copied. Here it is to copy yourself:');
    second.app.stop();
  });

  it('opening the link shows that program with the two buttons and no chips; a bet there counts as a "More programs" bet', () => {
    const { app, store } = start({}, '#/p/150');
    expect(text('#program-heading')).toBe('Program 150');
    expect(text('.card li')).toBe(firstLine(150));
    expect(button('It stops')).toBeDefined();
    expect(button('It never stops')).toBeDefined();
    expect($('.balance')).toBeNull();
    expect($('input[name="stake"]')).toBeNull();
    press('It stops');
    expect(text('.result h3')).not.toBeNull();
    expect(button('Next program')).toBeUndefined();
    expect([...document.querySelectorAll<HTMLAnchorElement>('.result .day-more a')].map((a) => a.getAttribute('href'))).toEqual(['#/more', '#/']);
    expect(storedMore(store).played.map((b) => b.id)).toEqual([150]);
    // "More programs" does not offer it again.
    go('#/more');
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [...storedMore(store).played, ...moreOrder(bank, 1).slice(0, 3).map((p) => ({ id: p.id, side: 'stops', correct: true, at: '' }))] }));
    window.dispatchEvent(new StorageEvent('storage', { key: MORE_KEY }));
    // The program shown was among them: its result stays, with the notice; then the next unplayed one.
    expect(text('.card li')).toBe(firstLine(moreOrder(bank, 1)[0].id));
    press('Next program');
    expect(text('.card li')).toBe(firstLine(moreOrder(bank, 1)[3].id));
    app.stop();
  });

  it('a program already bet shows its result', () => {
    const store = memory();
    store.set(MORE_KEY, JSON.stringify({ v: 1, owner: 'guest', played: [{ id: 150, side: 'forever', correct: false, at: '' }] }));
    const { app } = start({ store }, '#/p/150');
    expect(text('.result h3')).toBe('You were wrong');
    expect(button('It stops')).toBeUndefined();
    app.stop();
  });

  it('one of today\'s five: Today at the player\'s program, with "This one is number K of today\'s five."', () => {
    const { app } = start({}, '#/p/7');
    expect(text('.link-notice')).toBe("This one is number 3 of today's five.");
    expect(text('#program-heading')).toBe('Program 1 of 5');
    expect(window.location.hash).toBe('#/');
    expect([...document.querySelectorAll('.menu a[aria-current="page"]')].map((a) => a.textContent)).toEqual(['Today']);
    // The set is played in order: the notice stays until the player moves on.
    press('It stops');
    press('Just run it');
    expect(text('.link-notice')).toBe("This one is number 3 of today's five.");
    press('Next program');
    expect($('.link-notice')).toBeNull();
    app.stop();
  });

  it('a link followed in an open page to one of today\'s five, with the day finished, says so above the day card', () => {
    const { app } = start();
    for (let k = 0; k < 5; k++) {
      press('It stops');
      press('Just run it');
      if (button('Next program')) press('Next program');
    }
    go('#/p/13');
    expect(text('.link-notice')).toBe("This one is number 5 of today's five.");
    expect($('.day-card')).not.toBeNull();
    expect(document.activeElement).toBe($('#day-heading'));
    app.stop();
  });

  it.each([['#/p/9999'], ['#/p/abc'], ['#/p/'], ['#/p/1.5'], ['#/p/0']])('%s: "No such program." with a button to today\'s set', (hash) => {
    const { app } = start({}, hash);
    expect(text('#program-heading')).toBe('No such program.');
    expect($('.missing a.button-link')!.getAttribute('href')).toBe('#/');
    expect(text('.missing a.button-link')).toBe("Today's programs");
    app.stop();
  });
});

describe('AC-32 #/why', () => {
  it('asks the question; either answer is shown wrong with what Contrary then does; then the lesson', () => {
    const { app } = start({}, '#/why');
    expect(text('#why-heading')).toBe("Why can't a computer just tell you?");
    expect(text('.why-question')).toBe('You are the referee. Contrary asks you: will I stop? Then it does the opposite.');
    expect($('.why-lesson')!.hidden).toBe(true);
    expect($('.intro')).toBeNull();
    press('You will stop');
    expect(text('.why-outcome')).toBe('You said Contrary will stop. So Contrary goes round for ever: your answer was wrong.');
    expect($('.why-lesson')!.hidden).toBe(false);
    const lesson = text('.why-lesson')!;
    expect(lesson).toContain('any program in the referee\'s place meets the same trick');
    expect(lesson).toContain('no program can answer "will it stop?" for every program');
    expect(lesson).toContain('Alan Turing proved this in 1936');
    expect(lesson).toContain('saying "I cannot prove it" sometimes');
    press('You will never stop');
    expect(text('.why-outcome')).toBe('You said Contrary will never stop. So Contrary stops at once: your answer was wrong.');
    app.stop();
  });
});

describe('AC-33 #/nobody', () => {
  const run = (value: string) => {
    const box = $('#nobody-start') as HTMLInputElement;
    box.value = value;
    $('.nobody-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  };

  it('shows F2\'s stop rule and two lines, with 27 in the box; 27 gives 111 turns and 9,232', () => {
    const { app } = start({}, '#/nobody');
    expect(text('#nobody-heading')).toBe('The one nobody knows');
    expect([...document.querySelectorAll('.nobody .program li')].map((li) => li.textContent)).toEqual(['Stop when red is 1.', '1. If red is even: halve red.', 'Otherwise: triple red and add 1.']);
    expect(($('#nobody-start') as HTMLInputElement).value).toBe('27');
    expect($('label[for="nobody-start"]')!.textContent).toBe('Start red at');
    run('27');
    expect(text('.nobody-result')).toBe('It stopped after 111 turns. The highest value was 9,232.');
    app.stop();
  });

  it.each([
    ['1', 'Red is already 1, so it has already stopped: 0 turns.'],
    ['2', 'It stopped after 1 turn. The highest value was 2.'],
    ['837799', 'It stopped after 524 turns. The highest value was 2,974,984,576.'],
    ['1,000,000', 'It stopped after 152 turns. The highest value was 1,000,000.'],
    [' 1000 ', 'It stopped after 111 turns. The highest value was 9,232.'],
  ])('%j: %s', (value, said) => {
    const { app } = start({}, '#/nobody');
    run(value);
    expect(text('.nobody-result')).toBe(said);
    expect(text('.nobody-problem')).toBe('');
    app.stop();
  });

  it.each([['0'], ['1000001'], ['abc'], ['2.5'], [''], ['-3'], ['1e3'], ['12,34']])('%j: "Enter a whole number from 1 to 1,000,000."', (value) => {
    const { app } = start({}, '#/nobody');
    run('27');
    run(value);
    expect(text('.nobody-problem')).toBe('Enter a whole number from 1 to 1,000,000.');
    expect(text('.nobody-result')).toBe('');
    app.stop();
  });

  it('says what computers have checked, that every one stopped, that nobody has proved it, with the source', () => {
    const { app } = start({}, '#/nobody');
    const bound = text('.nobody-bound')!;
    expect(bound).toBe(
      'Computers have checked every start below 2 to the power 71 (more than 2,000 billion billion), and every one stopped. Nobody has proved that every start stops, so nobody knows. D. Barina, The Journal of Supercomputing, 2025.',
    );
    expect($('.nobody-bound sup')!.textContent).toBe('71');
    const a = $('.nobody-bound a') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('https://doi.org/10.1007/s11227-025-07337-0');
    expect(a.textContent).toBe('D. Barina, The Journal of Supercomputing, 2025');
    // 2^71 is more than 2,000 billion billion.
    expect(2n ** 71n > 2000n * 10n ** 18n).toBe(true);
    app.stop();
  });

  it('startOf and collatz', () => {
    expect([startOf('7'), startOf('1,000'), startOf('1000000'), startOf('01')]).toEqual([7, 1000, 1_000_000, 1]);
    expect([startOf('1,0000'), startOf('+5'), startOf('0x10')]).toEqual([null, null, null]);
    expect(collatz(27)).toEqual({ turns: 111, highest: 9232n });
    expect(collatz(1)).toEqual({ turns: 0, highest: 1n });
  });
});
