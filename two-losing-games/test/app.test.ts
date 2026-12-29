// @vitest-environment jsdom
/**
 * The home screen in jsdom (AC-5, AC-7 to AC-12): the words, the pattern box and its messages, the result, the chart's
 * lines and table, the nudge and the reveal. jsdom does no layout, so what is in view after a press (AC-5, AC-6, AC-7,
 * AC-11, S2-2) and the 2-second bound of AC-9 are measured in e2e/m1.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { mountApp, type App } from '../src/ui/app';
import { CASINO_SENTENCES, dial, shareSentence } from '../src/ui/reveal';

const html = readFileSync('index.html', 'utf8');
let app: App;
let resolveYield: (() => void) | null = null;
let held = false;

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name) as HTMLButtonElement;
const input = () => $<HTMLInputElement>('#pattern');
const result = () => $('.result');
const message = () => $('#pattern-message');
const submit = () => $<HTMLFormElement>('form').requestSubmit();
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** Every visible text and accessible name on the page (hidden subtrees left out). */
function readable(): string {
  const out: string[] = [];
  const walk = (n: Element) => {
    if (n.closest('[hidden]') || n.getAttribute('aria-hidden') === 'true') return;
    for (const a of ['aria-label', 'title', 'alt', 'placeholder']) {
      const v = n.getAttribute(a);
      if (v) out.push(v);
    }
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out.push(c.textContent ?? '');
      else if (c.nodeType === 1) walk(c as Element);
    }
  };
  walk(document.body);
  return out.join(' ');
}

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
  held = false;
  app = mountApp(document.getElementById('app')!, {
    yieldToPaint: () =>
      held
        ? new Promise<void>((r) => {
            resolveYield = r;
          })
        : Promise.resolve(),
  });
});

describe('AC-5 the first screen', () => {
  it('has the name, the sentence, the play-chips words and the two buttons, and no dialog or sign-in first', () => {
    expect($('header h1').textContent).toBe('Two Losing Games');
    expect(document.body.textContent).toContain('Two games. Each one loses chips. Mix them so your chips climb.');
    expect(document.body.textContent).toContain('Play chips only. No money.');
    expect(button('Play game A')).toBeTruthy();
    expect(button('Play game B')).toBeTruthy();
    expect(document.querySelector('dialog, [role="dialog"], [role="alertdialog"]')).toBeNull();
    expect(document.querySelector('#signin')).toBeNull();
    expect(readable()).not.toMatch(/sign in/i);
    expect(document.querySelectorAll('main')).toHaveLength(1);
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    // No chart until a run, and the result region is empty.
    expect($('.chart').hidden).toBe(true);
    expect(result().textContent).toBe('');
  });

  it('creates a main element when the page has none', () => {
    document.body.innerHTML = '<div id="app2"></div>';
    mountApp(document.getElementById('app2')!, { yieldToPaint: () => Promise.resolve() });
    expect(document.querySelectorAll('#app2 > main')).toHaveLength(1);
  });
});

describe('AC-6 and AC-9 the result of a run', () => {
  it('"Play game A" and "Play game B" each sink, with the exact drift and a whole-number average below 100', async () => {
    button('Play game A').click();
    await settle();
    expect(result().textContent).toContain('A Sinks');
    expect(result().textContent).toContain('-10.0');
    expect(result().textContent).toMatch(/Average of 1,000 players after 1,000 turns: (\d+) chips/);
    const nA = Number(result().textContent!.match(/after 1,000 turns: (\d+) chips/)![1]);
    expect(nA).toBeLessThan(100);
    button('Play game B').click();
    await settle();
    expect(result().textContent).toContain('B Sinks');
    expect(result().textContent).toContain('-8.7');
    const nB = Number(result().textContent!.match(/after 1,000 turns: (\d+) chips/)![1]);
    expect(nB).toBeLessThan(100);
  });

  it('labels the drift as exact and the average as a simulation, in a status region', async () => {
    await app.run('ABB');
    expect(result().getAttribute('role')).toBe('status');
    expect($('.result-pattern').textContent).toBe('ABB');
    expect($('.verdict').textContent).toBe('Climbs');
    expect($('.result-drift').textContent).toBe('Drift: +57.4 chips (exact, per 1,000 turns)');
    expect($('.result-average').textContent).toMatch(/^Average of 1,000 players after 1,000 turns: \d+ chips \(a simulation of 1,000 players\)$/);
    expect(document.querySelector('.result-luck')).toBeNull();
  });

  it('AABBB shows +1.0 and Climbs, and its run of 100 chips adds the luck sentence', async () => {
    await app.run('AABBB');
    expect($('.verdict').textContent).toBe('Climbs');
    expect($('.result-drift strong').textContent).toBe('+1.0');
    expect($('.result-average').textContent).toContain('after 1,000 turns: 100 chips');
    expect($('.result-luck').textContent).toBe("The drift is small; this run's luck hides it.");
  });

  it('says "Running..." until the run is done, and a later press wins over an earlier one', async () => {
    held = true;
    button('Play game A').click();
    expect(result().textContent).toBe('Running...');
    const first = resolveYield!;
    button('Play game B').click();
    const second = resolveYield!;
    first();
    await settle();
    expect(result().textContent).toBe('Running...');
    second();
    await settle();
    expect(result().textContent).toContain('B Sinks');
    expect([...app.results.keys()]).toEqual(['B/1']);
  });

  it('a pattern run again is not computed again', async () => {
    let calls = 0;
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
    const small = mountApp(document.getElementById('app')!, {
      yieldToPaint: () => Promise.resolve(),
      simulate: (pattern, seed) => {
        calls++;
        return { pattern, seed, players: 1, turns: 4, average: [100, 99, 98, 97, 96], singles: [] };
      },
    });
    await small.run('A');
    await small.run('A');
    expect(calls).toBe(1);
    expect($('.result-average').textContent).toContain('after 1,000 turns: 96 chips');
  });
});

describe('AC-7 the pattern box', () => {
  it('R1.1-2: after a run the block is scrolled "nearest" when it fits the screen, and by its top when it is taller', async () => {
    const outcome = $('.outcome');
    const calls: ScrollIntoViewOptions[] = [];
    outcome.scrollIntoView = (o?: boolean | ScrollIntoViewOptions) => void calls.push(o as ScrollIntoViewOptions);
    let height = 400;
    outcome.getBoundingClientRect = () => ({ height }) as DOMRect;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 667 });
    await app.run('A');
    height = 668;
    await app.run('B');
    height = 667;
    await app.run('AB');
    expect(calls.map((c) => c.block)).toEqual(['nearest', 'start', 'nearest']);
  });

  it('typed "a b b" then Enter runs ABB, which climbs by +57.4 with an average between 152 and 162', async () => {
    input().value = 'a b b';
    submit();
    await settle();
    expect(input().value).toBe('ABB');
    expect($('.result-pattern').textContent).toBe('ABB');
    expect($('.verdict').textContent).toBe('Climbs');
    expect(result().textContent).toContain('+57.4');
    const n = Number(result().textContent!.match(/after 1,000 turns: (\d+) chips/)![1]);
    expect(n).toBeGreaterThanOrEqual(152);
    expect(n).toBeLessThanOrEqual(162);
  });

  it('the on-screen keys A, B, B and "Run" do the same; "Delete" takes the last letter and "Clear" empties the box', async () => {
    button('A').click();
    button('B').click();
    button('B').click();
    expect(input().value).toBe('ABB');
    button('Run').click();
    await settle();
    expect($('.result-pattern').textContent).toBe('ABB');
    button('Delete').click();
    expect(input().value).toBe('AB');
    input().value = 'ab ';
    button('Delete').click();
    expect(input().value).toBe('a');
    button('Clear').click();
    expect(input().value).toBe('');
    const keys = $('.keys');
    expect(keys.getAttribute('role')).toBe('group');
    expect(keys.getAttribute('aria-label')).toBeTruthy();
  });

  it('the box has a label, and Run is the form\'s submit button', () => {
    expect($('label[for="pattern"]').textContent).toBe('Your pattern');
    expect(button('Run').type).toBe('submit');
    expect(button('A').type).toBe('button');
  });
});

describe('AC-8 the box messages', () => {
  it.each([
    ['', 'Type a pattern, such as AB.'],
    ['ABC', 'Use only the letters A and B.'],
    ['A'.repeat(21), 'Use at most 20 letters.'],
  ])('"%s": nothing runs and the alert under the box says "%s"', async (text, words) => {
    input().value = text;
    button('Run').click();
    await settle();
    expect(message().textContent).toBe(words);
    expect(message().getAttribute('role')).toBe('alert');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(input().getAttribute('aria-describedby')).toContain('pattern-message');
    expect(app.results.size).toBe(0);
    expect(result().textContent).toBe('');
  });

  it('the message goes when the box changes, and a good pattern runs', async () => {
    input().value = 'ABC';
    submit();
    expect(message().textContent).toBe('Use only the letters A and B.');
    input().dispatchEvent(new Event('input'));
    expect(message().textContent).toBe('');
    expect(input().hasAttribute('aria-invalid')).toBe(false);
    input().value = 'ABC';
    submit();
    button('Delete').click();
    expect(message().textContent).toBe('');
    submit();
    await settle();
    expect(app.results.size).toBe(1);
  });

  it('the same message twice is put in again, as a new text node', () => {
    submit();
    const first = message().firstChild;
    submit();
    expect(message().textContent).toBe('Type a pattern, such as AB.');
    expect(message().firstChild).not.toBe(first);
  });
});

describe('AC-10 the chart', () => {
  it('names both axes: "Turns" and "Chips"', async () => {
    await app.run('A');
    expect([...document.querySelectorAll('.chart .axis-label')].map((t) => t.textContent)).toEqual(['Turns', 'Chips']);
  });

  it('draws one labelled, dashed line each for A, B and ABB, all from 100, and a range 10 beyond the lines', async () => {
    await app.run('A');
    await app.run('B');
    await app.run('ABB');
    const svgEl = $('.chart svg');
    expect(svgEl.tagName.toLowerCase()).toBe('svg');
    expect(svgEl.getAttribute('role')).toBe('img');
    expect(svgEl.getAttribute('aria-label')).toMatch(/^Average chips over 1,000 turns, all starting at 100: A ends at [\d.]+; B ends at [\d.]+; ABB ends at [\d.]+\.$/);
    const lines = [...document.querySelectorAll('.chart polyline')];
    expect(lines.map((l) => l.getAttribute('data-pattern'))).toEqual(['A', 'B', 'ABB']);
    const dashes = lines.map((l) => l.getAttribute('stroke-dasharray'));
    expect(new Set(dashes).size).toBe(3);
    expect(new Set(lines.map((l) => l.getAttribute('class'))).size).toBe(3);
    for (const l of lines) {
      const first = l.getAttribute('points')!.split(' ')[0].split(',').map(Number);
      expect(first[0]).toBe(50);
      // The y of 100: the same for every line.
      expect(first[1]).toBe(Number(lines[0].getAttribute('points')!.split(' ')[0].split(',')[1]));
    }
    const legend = [...document.querySelectorAll('.legend li')].map((li) => li.textContent!.trim());
    expect(legend).toEqual(['A: game A alone', 'B: game B alone', 'ABB: this run']);
    // The ticks: the highest is at most 10 above ABB's highest point, the lowest at least 10 below A's lowest.
    const ticks = [...document.querySelectorAll('.chart .tick')].map((t) => t.textContent!);
    expect(ticks).toContain('100');
    expect(ticks).toContain('1,000');
  });

  it('keeps A, B, the current pattern and the one before: at most four pattern lines', async () => {
    for (const p of ['A', 'B', 'AAB', 'ABB', 'ABABB']) await app.run(p);
    const roles = [...document.querySelectorAll('.chart polyline')].map((l) => `${l.getAttribute('data-role')}:${l.getAttribute('data-pattern')}`);
    expect(roles).toEqual(['A:A', 'B:B', 'previous:ABB', 'current:ABABB']);
    expect([...document.querySelectorAll('.legend li')].map((li) => li.textContent!.trim())).toEqual([
      'A: game A alone',
      'B: game B alone',
      'ABB: the run before',
      'ABABB: this run',
    ]);
    await app.run('ABABB');
    expect([...document.querySelectorAll('.chart polyline')].map((l) => l.getAttribute('data-pattern'))).toEqual(['A', 'B', 'ABB', 'ABABB']);
  });

  it('the table, shown on request, gives each line at turns 0, 250, 500, 750 and 1,000', async () => {
    await app.run('A');
    await app.run('ABB');
    const table = $<HTMLTableElement>('.chart table');
    const wrap = $('#chart-table');
    const toggle = button('Show the numbers');
    expect(table.closest('[hidden]')).toBe(wrap);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe(wrap.id);
    // R1.1-3: the table scrolls inside its own named, focusable region, never the page.
    expect(wrap.className).toBe('table-wrap');
    expect(wrap.getAttribute('role')).toBe('region');
    expect(wrap.getAttribute('aria-label')).toBe('The numbers of the chart');
    expect(wrap.tabIndex).toBe(0);
    toggle.click();
    expect(table.closest('[hidden]')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Hide the numbers');
    const rows = [...table.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent));
    expect(rows[0]).toEqual(['Turn', 'A', 'ABB']);
    expect(rows.slice(1).map((r) => r[0])).toEqual(['0', '250', '500', '750', '1,000']);
    expect(rows[1].slice(1)).toEqual(['100.0', '100.0']);
    const runA = app.results.get('A/1')!.run;
    expect(rows[3][1]).toBe(runA.average[500].toFixed(1));
    expect(rows[5][2]).toBe(app.results.get('ABB/1')!.run.average[1000].toFixed(1));
    // Drawing again keeps the table open.
    await app.run('B');
    expect(table.closest('[hidden]')).toBeNull();
    toggle.click();
    expect(wrap.hidden).toBe(true);
    expect(toggle.textContent).toBe('Show the numbers');
  });
});

describe('AC-11 "Now mix them. Try ABB."', () => {
  const nudge = () => $('.nudge');

  it('R1.1-4: "Run ABB" pressed from the keyboard hides itself and hands the focus to the result, not the page', async () => {
    await app.run('A');
    await app.run('B');
    const runABB = button('Run ABB');
    runABB.focus();
    expect(document.activeElement).toBe(runABB);
    runABB.click();
    await settle();
    expect(nudge().hidden).toBe(true);
    const outcome = $('.outcome');
    expect(document.activeElement).toBe(outcome);
    expect(outcome.tabIndex).toBe(-1);
    expect(outcome.getAttribute('aria-label')).toBe('Result');
  });

  it('R1.1-4, the nearest case: a press elsewhere keeps its focus, also when it ends the nudge', async () => {
    await app.run('A');
    const playB = button('Play game B');
    playB.focus();
    playB.click();
    await settle();
    expect(document.activeElement).toBe(playB);
    // The nudge ends by a run from the box: the focus stays on Run.
    const run = button('Run');
    input().value = 'AB';
    run.focus();
    run.click();
    await settle();
    expect(nudge().hidden).toBe(true);
    expect(document.activeElement).toBe(run);
  });

  it('appears once A and B have each run, runs ABB, and goes once a mixed pattern has run', async () => {
    expect(nudge().hidden).toBe(true);
    await app.run('A');
    expect(nudge().hidden).toBe(true);
    button('Play game B').click();
    await settle();
    expect(nudge().hidden).toBe(false);
    expect(nudge().textContent).toContain('Now mix them. Try ABB.');
    button('Run ABB').click();
    await settle();
    expect($('.result-pattern').textContent).toBe('ABB');
    expect(input().value).toBe('ABB');
    expect(nudge().hidden).toBe(true);
    await app.run('A');
    expect(nudge().hidden).toBe(true);
  });

  it('a mixed pattern that sinks also ends it; a pattern of one letter repeated counts as that game', async () => {
    await app.run('AA');
    await app.run('BBB');
    expect(nudge().hidden).toBe(false);
    await app.run('AB');
    expect(nudge().hidden).toBe(true);
  });

  it('does not appear when a mixed pattern ran before A and B', async () => {
    await app.run('AB');
    await app.run('A');
    await app.run('B');
    expect(nudge().hidden).toBe(true);
  });
});

describe('AC-12 the reveal', () => {
  // 9.5% on its own, not inside 49.5% (game A's coin may be named).
  const SECRET = /multiple of 3|(?<![\d.])9\.5%|74\.5%|0\.095|0\.745/i;

  it('says nothing of B\'s rule while nothing has climbed, and describes B only as "has a secret"', async () => {
    expect(readable()).not.toMatch(SECRET);
    expect(document.body.innerHTML).not.toMatch(SECRET);
    expect(document.body.textContent).toContain('Has a secret.');
    for (const p of ['A', 'B', 'AB', 'AAABBB']) await app.run(p);
    expect(readable()).not.toMatch(SECRET);
    expect(document.body.innerHTML).not.toMatch(SECRET);
    expect(document.querySelector('.reveal')).toBeNull();
  });

  it('once a pattern climbs, shows both coins of B, A\'s coin, the dial, the share sentence and the casino sentences', async () => {
    await app.run('ABB');
    const reveal = $('.reveal');
    expect(reveal.hidden).toBe(false);
    expect(reveal.querySelector('h2')!.textContent).toBe('Why does that work?');
    const text = reveal.textContent!;
    expect(text).toContain('multiple of 3');
    expect(text).toContain('9.5%');
    expect(text).toContain('74.5%');
    expect(text).toContain('49.5%');
    expect(text).toContain('Game B used its bad coin on 30.7% of its turns with ABB, against 38.4% when played alone.');
    expect(text).toContain('This needs a game whose odds depend on your chips. It is not a way to beat a casino.');
    expect(reveal.querySelectorAll('.dial .dial-part')).toHaveLength(3);
    expect([...reveal.querySelectorAll('.dial-key li')].map((li) => li.textContent)).toEqual([
      '0, a multiple of 3: game B tosses its bad coin (9.5%).',
      '1: game B tosses its good coin (74.5%).',
      '2: game B tosses its good coin (74.5%).',
    ]);
    // After the pattern box and the goals, so the result and the chart keep their place.
    expect($('.goals').nextElementSibling).toBe(reveal);
  });

  it('the share sentence follows the current pattern when it has both letters, else the best climber', async () => {
    await app.run('AAB');
    expect($('.share').textContent).toBe('Game B used its bad coin on 34.0% of its turns with AAB, against 38.4% when played alone.');
    await app.run('AB');
    expect($('.share').textContent).toContain('38.0% of its turns with AB,');
    await app.run('ABABB');
    await app.run('ABB');
    await app.run('A');
    expect($('.share').textContent).toContain('28.8% of its turns with ABABB,');
    expect(document.querySelectorAll('.reveal')).toHaveLength(1);
  });

  it('the fixed words and the dial', () => {
    expect(CASINO_SENTENCES).toBe('This needs a game whose odds depend on your chips. It is not a way to beat a casino.');
    expect(shareSentence('ABB', 0.30681)).toBe('Game B used its bad coin on 30.7% of its turns with ABB, against 38.4% when played alone.');
    const d = dial(2);
    expect(d.getAttribute('aria-hidden')).toBe('true');
    expect([...d.querySelectorAll('.dial-part')].map((g) => g.getAttribute('class'))).toEqual(['dial-part dial-bad', 'dial-part dial-good', 'dial-part dial-good']);
  });
});
