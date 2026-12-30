// @vitest-environment jsdom
/**
 * Milestone 3 on the page, in jsdom: the step-by-step player (AC-13, AC-15), the player who sees the dial (AC-14),
 * both with the reveal opened on load (S2-5), "New luck" (AC-17), the single players (AC-18), and the finding carried
 * from milestone 2 (R2.3-1) with the guard G8 beside it. What is in view after a press is measured in e2e/m3.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_MESSAGE } from '../src/core/list';
import { tableValue } from '../src/core/chart';
import { finalAverage, simulateSeeing } from '../src/core/run';
import { allStrategyForms } from '../src/core/strategy';
import { LIST_KEY } from '../src/lib/device-list';
import { mountApp, NOT_LISTED, randomSeed, SINGLES_SENTENCE, type App, type AppOptions } from '../src/ui/app';
import { H } from '../src/ui/chart';
import { dial, LOOKS_FIRST } from '../src/ui/reveal';

const html = readFileSync('index.html', 'utf8');
let app: App;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), ...opts });
  return app;
};
/** A fake coin: the numbers given, in order, then `rest` for ever. */
const fakeRandom = (seq: number[], rest = 0.99) => {
  let i = 0;
  return () => (i < seq.length ? seq[i++] : rest);
};
const statusLines = () => $$('.step-status p').map((p) => p.textContent);
const lines = (role: string) => $$(`.chart-svg polyline[data-role="${role}"]`);
/** The y axis's tick values. */
const yTicks = () => $$('.chart-svg .tick[x="44"]').map((t) => Number(t.textContent));
const tableColumn = (name: string) => {
  const heads = $$('.chart-table thead th').map((th) => th.textContent);
  const col = heads.indexOf(name);
  return col < 0 ? null : $$('.chart-table tbody tr').map((tr) => tr.children[col].textContent);
};

/** The storage listeners of the pages this file mounts, taken off after each test, so an earlier page's never acts. */
let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);
beforeEach(() => {
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, o?: AddEventListenerOptions) => {
    if (type === 'storage') listeners.push(fn);
    addListener(type, fn, o);
  }) as never);
  window.scrollTo = () => undefined;
  localStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
});

describe('AC-13 the step-by-step player', () => {
  it('starts at 100 with the dial on 1, inside the reveal, with its region a role="status"', async () => {
    mount();
    await app.run('ABB');
    const step = $('.reveal .step');
    expect(step.getAttribute('role')).toBe('group');
    expect($('#step-heading').textContent).toBe('Toss it yourself');
    expect($('.step-status').getAttribute('role')).toBe('status');
    expect($('.dial-caption').textContent).toBe('The dial shows the remainder when your chips are divided by 3. At 100 chips it points to 1.');
    expect($('.dial-slot').innerHTML).toBe(dial(1).outerHTML);
    expect($('.following').textContent).toBe('"Next turn" follows ABB.');
  });

  it('"Next turn", "Toss A" and "Toss B" each say the coin and its odds, Win or Lose, the chips and the dial', async () => {
    mount({ random: fakeRandom([0.1, 0.9, 0.9, 0.9, 0.5]) });
    await app.run('ABB');
    byName('Next turn').click();
    expect(statusLines()).toEqual(["Turn 1: game A's coin (wins 49.5%). Win. Chips: 101. Dial: 2."]);
    expect($('.dial-slot').innerHTML).toBe(dial(2).outerHTML);
    byName('Next turn').click();
    expect(statusLines()).toEqual(["Turn 2: game B's good coin (wins 74.5%). Lose. Chips: 100. Dial: 1."]);
    byName('Toss A').click();
    expect(statusLines()).toEqual(["Turn 3: game A's coin (wins 49.5%). Lose. Chips: 99. Dial: 0."]);
    expect($('.dial-caption').textContent).toBe('The dial shows the remainder when your chips are divided by 3. At 99 chips it points to 0.');
    byName('Toss B').click();
    expect(statusLines()).toEqual(["Turn 4: game B's bad coin (wins 9.5%). Lose. Chips: 98. Dial: 2."]);
    // "Toss A" and "Toss B" do not move the pattern on: the next turn is ABB's third letter, B.
    byName('Next turn').click();
    expect(statusLines()).toEqual(["Turn 5: game B's good coin (wins 74.5%). Win. Chips: 99. Dial: 0."]);
  });

  it('"Play 10 turns" makes ten turns of the pattern; "Start again" returns to 100', async () => {
    mount({ random: fakeRandom([], 0.99) });
    await app.run('ABB');
    byName('Play 10 turns').click();
    // Ten losses from 100; turn 10 is ABB's tenth letter, A, at 91 chips (dial 1).
    expect(statusLines()).toEqual(['10 turns of ABB: -10 chips.', "Turn 10: game A's coin (wins 49.5%). Lose. Chips: 90. Dial: 0."]);
    expect($('.dial-slot').innerHTML).toBe(dial(0).outerHTML);
    byName('Start again').click();
    expect(statusLines()).toEqual(['Back to 100 chips. Dial: 1.']);
    expect($('.dial-slot').innerHTML).toBe(dial(1).outerHTML);
    // After "Start again" the pattern starts from its first letter.
    byName('Next turn').click();
    expect(statusLines()[0]).toMatch(/^Turn 1: game A's coin/);
  });

  it('a gain says its plus sign; the step player follows the share sentence\'s pattern, and a new one starts at its first letter', async () => {
    mount({ random: fakeRandom([], 0) });
    await app.run('ABB');
    byName('Next turn').click();
    await app.run('AABB');
    expect($('.following').textContent).toBe('"Next turn" follows AABB.');
    byName('Play 10 turns').click();
    // Every toss wins; the chips go on from 101.
    expect(statusLines()).toEqual(['10 turns of AABB: +10 chips.', "Turn 11: game A's coin (wins 49.5%). Win. Chips: 111. Dial: 0."]);
    // A run of game A alone: the share sentence, and the step player, go to the climber with the highest drift, ABB.
    await app.run('A');
    expect($('.following').textContent).toBe('"Next turn" follows ABB.');
    expect($('.step-counts').textContent).toMatch(/^Turns tossed by hand: 11\. Chips: 111\./);
  });
});

describe('AC-15 the hand count', () => {
  it('counts the turns tossed by hand, the chips, and the B tosses on the bad coin', async () => {
    mount({ random: fakeRandom([0.9, 0.9, 0.9, 0.9]) });
    await app.run('ABB');
    expect($('.step-counts').textContent).toBe("Turns tossed by hand: 0. Chips: 100. Game B's tosses on its bad coin: 0 of 0.");
    byName('Toss A').click(); // 99, dial 0
    byName('Toss B').click(); // bad coin, 98
    byName('Toss B').click(); // good coin, 97
    expect($('.step-counts').textContent).toBe("Turns tossed by hand: 3. Chips: 97. Game B's tosses on its bad coin: 1 of 2.");
    byName('Play 10 turns').click();
    expect($('.step-counts').textContent).toMatch(/^Turns tossed by hand: 13\. Chips: 87\. Game B's tosses on its bad coin: \d+ of 8\.$/);
    byName('Start again').click();
    expect($('.step-counts').textContent).toBe("Turns tossed by hand: 0. Chips: 100. Game B's tosses on its bad coin: 0 of 0.");
  });
});

describe('AC-14 the player who sees the dial', () => {
  it('says its heading, its rule, +314.5 and the two sentences of section 3 whole', async () => {
    mount();
    await app.run('ABB');
    const seeing = $('.reveal .seeing');
    expect(seeing.querySelector('h3')!.textContent).toBe('A player who can see the dial');
    expect(seeing.textContent).toContain('Its rule: A on a multiple of 3, B otherwise.');
    expect(seeing.textContent).toContain('Exact drift: +314.5 chips per 1,000 turns.');
    expect($('.looks-first').textContent).toBe(
      'A fixed pattern is a plan made in advance: it never looks at your chips. A player who can see the dial looks first and then chooses, and does far better.',
    );
    expect(LOOKS_FIRST).toBe($('.looks-first').textContent);
  });

  it('"Run that player" adds its labelled average line, above 350 after 1,000 turns; pressed again it goes', async () => {
    mount();
    await app.run('ABB');
    const button = byName('Run that player');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(lines('seeing')).toHaveLength(0);
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(lines('seeing')).toHaveLength(1);
    expect(lines('seeing')[0].getAttribute('stroke-dasharray')).toBe('1 3 7 3');
    expect(lines('current')).toHaveLength(1);
    expect($('.legend li[data-role="seeing"]').textContent!.trim()).toBe('Sees the dial: A on a multiple of 3, B otherwise');
    expect($('.chart-svg').getAttribute('aria-label')).toMatch(/Sees the dial ends at (\d+\.\d)\.$/);
    const end = Number($('.chart-svg').getAttribute('aria-label')!.match(/Sees the dial ends at (\d+\.\d)/)![1]);
    expect(end).toBeGreaterThan(350);
    expect($('.seeing-status').textContent).toBe(`Average of 1,000 players who see the dial, after 1,000 turns: ${Math.round(end)} chips. Its line is on the chart above.`);
    expect($('.seeing-status').getAttribute('role')).toBe('status');
    // AC-10: the table gives the seeing player's chips too.
    const column = tableColumn('Sees the dial')!;
    expect(column[0]).toBe('100.0');
    expect(Number(column[4])).toBeGreaterThan(350);
    button.click();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(lines('seeing')).toHaveLength(0);
    expect($('.legend li[data-role="seeing"]')).toBeNull();
    expect(tableColumn('Sees the dial')).toBeNull();
    expect($('.seeing-status').textContent).toBe('');
    expect($('.chart').hidden).toBe(false);
  });

  it('stays on the chart through later runs and "New luck"', async () => {
    mount({ newSeed: () => 7 });
    await app.run('ABB');
    byName('Run that player').click();
    await app.run('AABB');
    expect(lines('seeing')).toHaveLength(1);
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/AABB/7');
    expect(lines('seeing')).toHaveLength(1);
  });

  it('D-33: "New luck" and a link with a seed leave the seeing player on seed 1', async () => {
    const seedOne = tableValue(simulateSeeing(1).average, 1000);
    mount({ newSeed: () => 7 });
    await app.run('ABB');
    byName('Run that player').click();
    byName('Show the numbers').click();
    expect(tableColumn('Sees the dial')![4]).toBe(seedOne);
    const drawn = lines('seeing')[0].getAttribute('points');
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/ABB/7');
    expect(tableColumn('Sees the dial')![4]).toBe(seedOne);
    expect($('.seeing-status').textContent).toContain(`${Math.round(Number(seedOne))} chips`);
    // Another form: a typed link with a seed, the switch pressed after it.
    mount();
    await app.route('#/p/AABB/9');
    byName('Run that player').click();
    byName('Show the numbers').click();
    expect(tableColumn('Sees the dial')![4]).toBe(seedOne);
    expect(drawn).not.toBeNull();
  });
});

describe('R3.1-1 the A and B lines are the run just shown', () => {
  const end = (game: string) => Number($('.chart-svg').getAttribute('aria-label')!.match(new RegExp(`(?:^|: |; )${game} ends at (-?\\d+\\.\\d)`))![1]);
  const column = (game: string) => tableColumn(game)![4];

  for (const game of ['A', 'B'] as const) {
    const press = `Play game ${game}`;
    it(`${press}, "New luck", ${press}: the line, its name, the table and the single players are seed 1's again`, async () => {
      mount({ newSeed: () => 7 });
      byName(press).click();
      await settle();
      byName('Show the numbers').click();
      byName('Show 5 single players').click();
      const one = app.results.get(`${game}/1`)!;
      const drawn = lines(game)[0].getAttribute('points');
      const thin = lines('single').map((l) => l.getAttribute('points'));
      expect(column(game)).toBe(tableValue(one.run.average, 1000));
      // The nearest case, right before: after "New luck" the line is the new run.
      byName('New luck').click();
      await settle();
      const seven = app.results.get(`${game}/7`)!;
      expect(location.hash).toBe(`#/p/${game}/7`);
      expect(column(game)).toBe(tableValue(seven.run.average, 1000));
      expect(lines(game)[0].getAttribute('points')).not.toBe(drawn);
      // The named case: the button again, a run met before.
      byName(press).click();
      await settle();
      expect(location.hash).toBe(`#/p/${game}`);
      expect($('.result-average').textContent).toContain(`after 1,000 turns: ${one.averageShown} chips`);
      expect(column(game)).toBe(tableValue(one.run.average, 1000));
      expect(end(game).toFixed(1)).toBe(tableValue(one.run.average, 1000));
      expect(lines(game)[0].getAttribute('points')).toBe(drawn);
      expect(lines('single').map((l) => l.getAttribute('points'))).toEqual(thin);
    });
  }

  it('a typed link with a seed, then the button: the line is seed 1\'s; the link itself draws its own seed', async () => {
    mount();
    await app.run('A');
    byName('Show the numbers').click();
    const drawn = lines('A')[0].getAttribute('points');
    await app.route('#/p/A/5');
    expect(column('A')).toBe(tableValue(app.results.get('A/5')!.run.average, 1000));
    byName('Play game A').click();
    await settle();
    expect(column('A')).toBe(tableValue(app.results.get('A/1')!.run.average, 1000));
    expect(lines('A')[0].getAttribute('points')).toBe(drawn);
    // Lower case with a seed, for B.
    await app.run('B');
    await app.route('#/p/b/5');
    expect(location.hash).toBe('#/p/B/5');
    expect(column('B')).toBe(tableValue(app.results.get('B/5')!.run.average, 1000));
    await app.route('#/p/B');
    expect(column('B')).toBe(tableValue(app.results.get('B/1')!.run.average, 1000));
  });

  it('with a mix shown, the A line is the A run pressed last, not the one made last', async () => {
    mount({ newSeed: () => 7 });
    await app.run('A');
    byName('New luck').click();
    await settle();
    await app.run('ABB');
    byName('Play game A').click();
    await settle();
    await app.run('ABB');
    byName('Show the numbers').click();
    expect($$('.legend li').map((li) => li.dataset.role)).toEqual(['A', 'current']);
    expect(column('A')).toBe(tableValue(app.results.get('A/1')!.run.average, 1000));
  });
});

describe('S2-5 the reveal opened on load', () => {
  it('the step player follows the share sentence\'s pattern, with no run this visit', () => {
    localStorage.setItem(LIST_KEY, '["ABB","ABABB","A"]');
    mount({ random: fakeRandom([0.1]) });
    expect($('.reveal').hidden).toBe(false);
    expect($('.chart').hidden).toBe(true);
    // ABABB has the highest drift of the kept climbers, so the share sentence and the step player are about it.
    expect($('.share').textContent).toMatch(/ with ABABB,/);
    expect($('.following').textContent).toBe('"Next turn" follows ABABB.');
    byName('Next turn').click();
    expect(statusLines()).toEqual(["Turn 1: game A's coin (wins 49.5%). Win. Chips: 101. Dial: 2."]);
  });

  it('"Run that player" draws the chart with that line alone, without "New luck" or the single players; off hides it again', async () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    mount();
    expect($('.chart').hidden).toBe(true);
    byName('Run that player').click();
    expect($('.chart').hidden).toBe(false);
    expect($$('.chart-svg polyline').map((p) => p.dataset.role)).toEqual(['seeing']);
    expect($$('.legend li').map((li) => li.dataset.role)).toEqual(['seeing']);
    expect(byName('New luck').hidden).toBe(true);
    expect(byName('Show 5 single players').hidden).toBe(true);
    expect(location.hash).toBe('');
    // A run then joins it, and brings "New luck" and the single players.
    await app.run('ABB');
    expect($$('.chart-svg polyline').map((p) => p.dataset.role)).toEqual(['current', 'seeing']);
    expect(byName('New luck').hidden).toBe(false);
    byName('Run that player').click();
    expect($$('.chart-svg polyline').map((p) => p.dataset.role)).toEqual(['current']);
  });

  it('the nearest case: switched off before any run, no chart is left', () => {
    localStorage.setItem(LIST_KEY, '["ABB"]');
    mount();
    byName('Run that player').click();
    byName('Run that player').click();
    expect($('.chart').hidden).toBe(true);
    expect($('.seeing-status').textContent).toBe('');
  });
});

describe('AC-17 "New luck"', () => {
  it('runs ABB again with a new seed, which the address shows; the average stays within 5 of 157.0 and the drift is unchanged', async () => {
    mount({ newSeed: () => 4242 });
    await app.run('ABB');
    const drift = $('.result-drift strong').textContent;
    expect(drift).toBe('+57.4');
    const before = app.results.get('ABB/1')!;
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/ABB/4242');
    const after = app.results.get('ABB/4242')!;
    expect(after.run.seed).toBe(4242);
    expect(finalAverage(after.run)).not.toBe(finalAverage(before.run));
    expect(Math.abs(finalAverage(after.run) - 157.0)).toBeLessThanOrEqual(5);
    expect($('.result-drift strong').textContent).toBe(drift);
    expect($('.result-average').textContent).toContain(`after 1,000 turns: ${after.averageShown} chips`);
    // The same pattern, so its line is this run's and no line is "the run before".
    expect(lines('previous')).toHaveLength(0);
    expect($<HTMLInputElement>('#pattern').value).toBe('ABB');
    // One entry in the list still.
    expect(JSON.parse(localStorage.getItem(LIST_KEY)!)).toEqual(['ABB']);
  });

  it('never keeps the seed shown: it asks again, and after five repeats moves on by one', async () => {
    const asked: number[] = [];
    const seeds = [1, 1, 9];
    mount({ newSeed: () => (asked.push(0), seeds.shift() ?? 1) });
    await app.run('ABB');
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/ABB/9');
    expect(asked).toHaveLength(3);
    // From seed 9, a source that keeps giving 9 ends at 10; from 999999, at 1.
    mount({ newSeed: () => 9 });
    await app.run('ABB', 9);
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/ABB/10');
    mount({ newSeed: () => 999999 });
    await app.run('ABB', 999999);
    byName('New luck').click();
    await settle();
    expect(location.hash).toBe('#/p/ABB');
  });

  it('the default seed comes from the browser\'s random source, a whole number from 1 to 999999', () => {
    const spy = vi.spyOn(crypto, 'getRandomValues');
    for (const [raw, seed] of [
      [0, 1],
      [999998, 999999],
      [999999, 1],
      [4294967295, (4294967295 % 999999) + 1],
    ]) {
      spy.mockImplementationOnce(((a: Uint32Array) => {
        a[0] = raw;
        return a;
      }) as never);
      expect(randomSeed()).toBe(seed);
    }
    spy.mockRestore();
    for (let i = 0; i < 20; i++) {
      const s = randomSeed();
      expect(Number.isInteger(s) && s >= 1 && s <= 999999).toBe(true);
    }
  });

  it('is there only with a run shown', async () => {
    mount();
    expect($('.chart').hidden).toBe(true);
    await app.run('A');
    expect(byName('New luck').hidden).toBe(false);
  });
});

describe('AC-18 "Show 5 single players"', () => {
  it('draws five thin lines from the same run, widens the range to hold them and says why; off removes them', async () => {
    mount();
    await app.run('ABB');
    const toggle = byName('Show 5 single players');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect($('.singles-note').hidden).toBe(true);
    const ticksBefore = yTicks();
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    const thin = lines('single');
    expect(thin).toHaveLength(5);
    for (const l of thin) {
      expect(l.getAttribute('stroke-width')).toBe('1');
      expect(l.classList.contains('line-single')).toBe(true);
      // Unlabelled: no legend entry, no pattern.
      expect(l.dataset.pattern).toBeUndefined();
    }
    expect($$('.legend li')).toHaveLength(1);
    // The same run's first five players: their paths reach past the average line, and the range holds every point.
    const run = app.results.get('ABB/1')!.run;
    expect(run.singles).toHaveLength(5);
    const lo = Math.min(...run.singles.flat());
    const hi = Math.max(...run.singles.flat());
    const ticksAfter = yTicks();
    expect(Math.min(...ticksAfter)).toBeLessThan(Math.min(...ticksBefore));
    expect(Math.max(...ticksAfter)).toBeGreaterThan(Math.max(...ticksBefore));
    expect(Math.min(...ticksAfter)).toBeLessThanOrEqual(lo);
    expect(Math.max(...ticksAfter)).toBeGreaterThanOrEqual(hi - 10);
    for (const l of thin) {
      for (const pt of l.getAttribute('points')!.split(' ')) {
        const y = Number(pt.split(',')[1]);
        expect(y).toBeGreaterThanOrEqual(10);
        expect(y).toBeLessThanOrEqual(H - 38);
      }
    }
    expect($('.singles-note').hidden).toBe(false);
    expect($('.singles-note').textContent).toBe("One player's luck is wider than the effect. The average shows the drift.");
    expect(SINGLES_SENTENCE).toBe($('.singles-note').textContent);
    expect($('.chart-svg').getAttribute('aria-label')).toMatch(/ With 5 single players\.$/);
    toggle.click();
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(lines('single')).toHaveLength(0);
    expect($('.singles-note').hidden).toBe(true);
    expect(yTicks()).toEqual(ticksBefore);
  });

  it('switched on, the sentence is brought into view at once (nearest, no smooth scroll); switched off, nothing moves', async () => {
    mount();
    await app.run('ABB');
    const calls: [Element, unknown][] = [];
    Element.prototype.scrollIntoView = function (this: Element, arg?: unknown) {
      calls.push([this, arg]);
    };
    try {
      byName('Show 5 single players').click();
      expect(calls).toEqual([[$('.singles-note'), { block: 'nearest', inline: 'nearest' }]]);
      byName('Show 5 single players').click();
      expect(calls).toHaveLength(1);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('follow the run shown: a new run or "New luck" draws its own five', async () => {
    mount({ newSeed: () => 3 });
    await app.run('ABB');
    byName('Show 5 single players').click();
    const first = lines('single').map((l) => l.getAttribute('points'));
    byName('New luck').click();
    await settle();
    const second = lines('single').map((l) => l.getAttribute('points'));
    expect(second).toHaveLength(5);
    expect(second).not.toEqual(first);
    await app.run('A');
    expect(lines('single')).toHaveLength(5);
  });
});

describe('R2.3-1 a full list and an entry whose run it refused', () => {
  const forms = allStrategyForms(12)
    .filter((f) => f.length >= 9)
    .slice(0, 500);

  it('reopened (a reload, Back), the run still says the full-list message, not "Press Run to add it"', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(forms));
    mount();
    await app.route('#/p/ABABB');
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
    expect($('.result-not-listed')).toBeNull();
    expect(history.state).toMatchObject({ ran: 'ABABB' });
    // The reload: the same entry, with its mark, loaded again.
    mount();
    await app.route('#/p/ABABB');
    expect($('.result-full').textContent).toBe(FULL_MESSAGE);
    expect($('.result-not-listed')).toBeNull();
    expect(JSON.parse(localStorage.getItem(LIST_KEY)!)).toHaveLength(500);
  });

  it('the nearest case: with room in the list, the same reopened entry says "Press Run to add it", and Run adds it', async () => {
    localStorage.setItem(LIST_KEY, JSON.stringify(forms.slice(0, 499)));
    history.replaceState({ ran: 'ABABB' }, '', '#/p/ABABB');
    mount();
    await app.route('#/p/ABABB');
    expect($('.result-not-listed').textContent).toBe(NOT_LISTED);
    expect($('.result-full')).toBeNull();
    $<HTMLFormElement>('form').requestSubmit();
    await settle();
    expect($('.result-full')).toBeNull();
    expect($('.result-not-listed')).toBeNull();
    expect(JSON.parse(localStorage.getItem(LIST_KEY)!)).toContain('ABABB');
  });
});

describe("G8 another tab's change and an address that names a form not in the list", () => {
  it('a run the full list refused keeps its address when another tab changes the list', async () => {
    const forms = allStrategyForms(12)
      .filter((f) => f.length >= 9)
      .slice(0, 500);
    localStorage.setItem(LIST_KEY, JSON.stringify(forms));
    mount();
    await app.route('#/p/ABABB');
    localStorage.setItem(LIST_KEY, JSON.stringify(forms.slice(1)));
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect($$('.tried-list li')).toHaveLength(499);
    expect(location.hash).toBe('#/p/ABABB');
  });

  it('the nearest case: a listed form that another tab removes takes the address with it', async () => {
    localStorage.setItem(LIST_KEY, '["ABB","A"]');
    mount();
    await app.route('#/p/ABB');
    localStorage.setItem(LIST_KEY, '["A"]');
    window.dispatchEvent(new StorageEvent('storage', { key: LIST_KEY }));
    expect(location.hash).toBe('');
  });
});

describe('R3.2-1 the reveal names the highest drift as shown, and of equal ones the climber shown last', () => {
  const named = () => $('.share').textContent!.match(/ with ([AB]+),/)![1];

  it('ABABB, BABAB, ABABB, then Play game A: the reveal and the step player stay on ABABB; the reverse stays on BABAB', async () => {
    mount();
    for (const p of ['ABABB', 'BABAB', 'ABABB']) await app.run(p);
    byName('Play game A').click();
    await settle();
    expect(named()).toBe('ABABB');
    expect($('.following').textContent).toBe('"Next turn" follows ABABB.');
    mount();
    for (const p of ['BABAB', 'ABABB', 'BABAB']) await app.run(p);
    byName('Play game A').click();
    await settle();
    expect(named()).toBe('BABAB');
    expect($('.following').textContent).toBe('"Next turn" follows BABAB.');
  });

  it('the nearest case: a higher drift run earlier still wins over a lower one shown later (ABABB, ABB, then B)', async () => {
    mount();
    await app.run('ABABB');
    await app.run('ABB');
    byName('Play game B').click();
    await settle();
    expect(named()).toBe('ABABB');
  });

  it('another form: rotations whose drifts differ only in the last bits (ABB, BAB, BBA) tie at the tenth shown, so the one shown last is named', async () => {
    mount();
    for (const p of ['BBA', 'BAB', 'ABB']) await app.run(p);
    await app.run('A');
    expect(named()).toBe('ABB');
    await app.run('BAB');
    await app.run('B');
    expect(named()).toBe('BAB');
    // And a pattern with both letters is named itself, as AC-12 says, whatever ran before.
    await app.run('AABB');
    expect(named()).toBe('AABB');
  });

  it('with nothing run this visit, the kept list decides: its highest drift, and of equal ones the first kept', () => {
    localStorage.setItem(LIST_KEY, '["ABB","ABABB","A"]');
    mount();
    expect(named()).toBe('ABABB');
  });
});
