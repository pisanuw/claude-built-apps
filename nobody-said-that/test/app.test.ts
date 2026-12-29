// @vitest-environment jsdom
/**
 * The page under jsdom: AC-5 (what the home page shows), AC-6 (crossing out, "Retrain" unavailable), AC-7 (the
 * message after "Retrain"), AC-8 (the result and "Next case"), AC-9 ("Start over"), AC-10 (the top bar on every
 * route), and the routes of milestone 1. Layout (the viewport, sideways scrolling) is checked in e2e/m1.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Account } from '../src/ui/account';
import { draw, parseRoute, startApp } from '../src/ui/app';
import { localKey } from '../src/ui/progress-store';
import { MOON, PENGUINS, WHALES } from './fixtures';

const html = readFileSync('index.html', 'utf8');
let stop: () => void = () => {};

const main = () => document.getElementById('app') as HTMLElement;
const sentence = () => main().querySelector('[data-testid="sentence"]')!.textContent;
const message = () => main().querySelector('[data-testid="message"]')!.textContent;
const lineButtons = () => [...main().querySelectorAll<HTMLButtonElement>('button.line')];
const line = (n: number) => lineButtons()[n - 1];
const button = (name: string) => [...main().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const retrain = () => button('Retrain');
const result = () => main().querySelector<HTMLElement>('section.result')!;
const press = (...lines: number[]) => lines.forEach((n) => line(n).click());

async function open(hash = '') {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  // replaceState sets the hash without a queued hashchange event, so no redraw comes later.
  history.replaceState(null, '', hash || '#');
  stop = startApp(main());
}

beforeEach(async () => {
  // Solves are kept in localStorage (AC-22); each test starts with none, so the home page is case 01.
  localStorage.clear();
  // jsdom has no scrolling; a route opened after the first scrolls to the top (AC-47).
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  await import('../src/lib/hw-theme.js');
  await open();
});
afterEach(() => stop());

const hashChange = async (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

describe('AC-5 the home page, with no click and no sign-in', () => {
  it('shows the heading, the intro, the start words, the AI\'s sentence, the task and the four numbered lines of case 01', () => {
    const text = main().textContent ?? '';
    expect(main().querySelector('h1')!.textContent).toBe('Nobody said that.');
    expect(text).toContain('This tiny AI has read only the lines below. Every line is true. What it just said is not.');
    expect(main().querySelector('[data-testid="start"]')!.textContent).toBe('Penguins are');
    expect(sentence()).toBe('Penguins are birds that fly at night.');
    expect(text).toContain('Cross out the lines that made it say that, then press Retrain. Cross out as few as you can.');
    expect(lineButtons().map((b) => [b.querySelector('.line-number')!.textContent, b.querySelector('.line-text')!.textContent])).toEqual(
      PENGUINS.lines.map((l, i) => [String(i + 1), l]),
    );
    expect(main().querySelector('ol')!.getAttribute('aria-label')).toBe('The notebook');
    // No sign-in in milestone 1.
    expect(document.body.textContent).not.toMatch(/Sign in|Email code/);
  });

  it('shows the parts in the order the viewport check relies on: sentence, task, then line 1', () => {
    const order = [main().querySelector('[data-testid="sentence"]')!, main().querySelector('.task')!, line(1)];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe('AC-6 crossing out a line', () => {
  it('a press strikes the line through, marks it "crossed out" and sets aria-pressed; a second press restores it', () => {
    const b = line(2);
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.classList.contains('crossed')).toBe(false);
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(b.classList.contains('crossed')).toBe(true);
    expect(b.querySelector('.line-tag')!.textContent).toBe('crossed out');
    expect(b.tagName).toBe('BUTTON');
    expect(b.type).toBe('button');
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(b.classList.contains('crossed')).toBe(false);
  });

  it('the sentence does not change until "Retrain" is pressed', () => {
    press(2);
    expect(sentence()).toBe(PENGUINS.first);
    retrain().click();
    expect(sentence()).toBe('Penguins are birds that swim.');
    press(2);
    expect(sentence()).toBe('Penguins are birds that swim.');
  });

  it('"Retrain" is marked unavailable with aria-disabled while the set equals the one last trained on, never with disabled', () => {
    const r = retrain();
    expect(r.getAttribute('aria-disabled')).toBe('true');
    expect(r.hasAttribute('disabled')).toBe(false);
    expect(r.tabIndex).toBe(0);
    // A press does nothing.
    r.click();
    expect(sentence()).toBe(PENGUINS.first);
    expect(message()).toBe('');
    press(4);
    expect(r.getAttribute('aria-disabled')).toBe('false');
    // Back to the trained set: unavailable again.
    press(4);
    expect(r.getAttribute('aria-disabled')).toBe('true');
    press(4);
    r.click();
    expect(r.getAttribute('aria-disabled')).toBe('true');
    expect(r.hasAttribute('disabled')).toBe(false);
    // After training on {4}, adding 2 makes it available; removing 4 and 2 again (the empty set) also differs.
    press(2);
    expect(r.getAttribute('aria-disabled')).toBe('false');
    press(2, 4);
    expect(r.getAttribute('aria-disabled')).toBe('false');
    press(4);
    expect(r.getAttribute('aria-disabled')).toBe('true');
  });

  it('a press on the unavailable "Retrain" keeps the message and the result as they are', () => {
    press(2);
    retrain().click();
    expect(message()).toBe('Fixed. Now it says only what line 1 says.');
    retrain().click();
    expect(message()).toBe('Fixed. Now it says only what line 1 says.');
    expect(result().hidden).toBe(false);
  });
});

describe('AC-7 the message after "Retrain"', () => {
  it.each([
    [[2], 'Penguins are birds that swim.', 'Fixed. Now it says only what line 1 says.'],
    [[1], "I don't know anything about that.", 'It still has to answer. Put a line back.'],
    [[4], 'Penguins are birds that fly at night.', 'It still says that.'],
  ])('Penguins with %j crossed out says %s and %s', (crossed, said, msg) => {
    press(...crossed);
    retrain().click();
    expect(sentence()).toBe(said);
    expect(message()).toBe(msg);
  });

  it('Moon with line 3 crossed out: "A new one. Nobody said that either."', async () => {
    await open('#/case/13');
    press(3);
    retrain().click();
    expect(sentence()).toBe('The Moon is a star that gives us light.');
    expect(message()).toBe('A new one. Nobody said that either.');
    expect(result().hidden).toBe(true);
  });

  it('the new sentence and its message are read by one polite live region (milestone 2: a copy beside the word buttons)', () => {
    const region = main().querySelector('[data-testid="announce"]')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.getAttribute('aria-atomic')).toBe('true');
    press(2);
    retrain().click();
    expect(region.textContent).toContain('Penguins are birds that swim.');
    expect(region.textContent).toContain('Fixed. Now it says only what line 1 says.');
  });
});

describe('AC-8 the result of a solved case', () => {
  it('gives the lines crossed out, "Best possible: N", the case\'s "why" sentence and "Next case"', () => {
    expect(result().hidden).toBe(true);
    press(3);
    retrain().click();
    expect(result().hidden).toBe(false);
    expect(result().querySelector('[data-testid="result-line"]')!.textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(result().querySelector('[data-testid="why"]')!.textContent).toBe('Penguins cannot fly.');
    const next = [...result().querySelectorAll('a')].find((a) => a.textContent === 'Next case')!;
    expect(next.getAttribute('href')).toBe('#/case/02');
  });

  it('counts every line crossed out, more than the best', async () => {
    await open('#/case/07');
    press(2, 3, 4);
    retrain().click();
    expect(message()).toBe('Fixed. Now it says only what line 1 says.');
    expect(result().querySelector('[data-testid="result-line"]')!.textContent).toBe('You crossed out 3. Best possible: 2. Tries: 1.');
  });

  it('"Next case" opens the next case in id order, and case 01 after the last one (milestone 3: 01 to 24)', async () => {
    const solveWith = (crossed: number[], said: string) => {
      press(...crossed);
      retrain().click();
      expect(sentence()).toBe(said);
      expect(result().hidden).toBe(false);
      return result().querySelector('a')!.getAttribute('href')!;
    };
    expect(solveWith([2], 'Penguins are birds that swim.')).toBe('#/case/02');
    await hashChange('#/case/06');
    expect(solveWith([1], 'Mercury is the closest planet to the Sun.')).toBe('#/case/07');
    await hashChange('#/case/07');
    expect(sentence()).toBe(WHALES.first);
    expect(solveWith([2, 4], 'Whales are animals that breathe air.')).toBe('#/case/08');
    await hashChange('#/case/13');
    expect(sentence()).toBe(MOON.first);
    expect(solveWith([1, 4], 'The Moon is a rock that orbits the Earth.')).toBe('#/case/14');
    await hashChange('#/case/24');
    const href = solveWith([1, 2, 3, 5], 'A spider is an animal with eight legs.');
    expect(href).toBe('#/case/01');
    await hashChange(href);
    expect(sentence()).toBe(PENGUINS.first);
    // A new route takes the focus to its heading.
    expect(document.activeElement).toBe(main().querySelector('h1'));
  });
});

describe('AC-9 "Start over"', () => {
  it('restores every line and shows the first sentence again', () => {
    press(1, 2, 3);
    retrain().click();
    expect(sentence()).toBe("I don't know anything about that.");
    button('Start over').click();
    expect(lineButtons().every((b) => b.getAttribute('aria-pressed') === 'false' && !b.classList.contains('crossed'))).toBe(true);
    expect(sentence()).toBe(PENGUINS.first);
    expect(message()).toBe('');
    expect(result().hidden).toBe(true);
    expect(retrain().getAttribute('aria-disabled')).toBe('true');
  });

  it('after a solve, hides the result; the case can be solved again', () => {
    press(2);
    retrain().click();
    button('Start over').click();
    expect(result().hidden).toBe(true);
    press(3);
    retrain().click();
    expect(result().hidden).toBe(false);
  });

  it('with lines crossed out but not yet trained on, also restores them', () => {
    press(2, 4);
    button('Start over').click();
    expect(lineButtons().every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(retrain().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('AC-10 the top bar on every route', () => {
  it.each(['', '#/', '#/case/07', '#/case/13', '#/case/99', '#/nowhere'])('%s: the app\'s name and the light and dark switch', async (hash) => {
    await open(hash);
    const bar = document.querySelector('header.top-bar')!;
    const name = bar.querySelector('a.app-name')!;
    expect(name.textContent).toBe('Nobody Said That');
    expect(name.getAttribute('href')).toBe('#/');
    expect(bar.querySelector('hw-theme-toggle')).not.toBeNull();
    // Milestones 3 and 4 add the links to their screens, "Cases" and "Make your own" (SPEC section 4); milestone 5
    // the sign-in slot after the switch (AC-32).
    expect([...bar.children].map((e) => e.tagName.toLowerCase())).toEqual(['a', 'nav', 'hw-theme-toggle', 'div']);
    expect(bar.lastElementChild!.id).toBe('signin');
    expect([...bar.querySelectorAll('nav a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Cases', '#/cases'],
      ['Make your own', '#/make'],
      ['How it works', '#/how'],
    ]);
    expect(main().contains(bar)).toBe(false);
  });
});

describe('the routes of milestones 1 and 3', () => {
  it('reads the hash', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/case/01')).toEqual({ name: 'case', id: '01' });
    expect(parseRoute('#/case/13')).toEqual({ name: 'case', id: '13' });
    expect(parseRoute('#/case/02')).toEqual({ name: 'case', id: '02' });
    expect(parseRoute('#/case/24')).toEqual({ name: 'case', id: '24' });
    expect(parseRoute('#/cases')).toEqual({ name: 'cases' });
    // AC-21: any other case number has no case (D-43).
    expect(parseRoute('#/case/99')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/00')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/25')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/1')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/013')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/')).toEqual({ name: 'no-case' });
    expect(parseRoute('#/case/01/x')).toEqual({ name: 'not-found' });
    expect(parseRoute('#/cases/')).toEqual({ name: 'not-found' });
    expect(parseRoute('#/nowhere')).toEqual({ name: 'not-found' });
  });

  it('any other route shows "Nothing here." with "Play case 1"', async () => {
    await open('#/nowhere');
    expect(main().querySelector('h1')!.textContent).toBe('Nothing here.');
    const link = main().querySelector('a')!;
    expect(link.textContent).toBe('Play case 1');
    expect(link.getAttribute('href')).toBe('#/case/01');
  });

  it('a case route shows its case number, without a leading zero', async () => {
    await open('#/case/07');
    expect(main().querySelector('.case-label')!.textContent).toBe('Case 7');
    expect(main().querySelector('[data-testid="start"]')!.textContent).toBe('Whales are');
    await open('#/');
    expect(main().querySelector('.case-label')!.textContent).toBe('Case 1');
  });

  it('draws into the element it is given, and a new route replaces the old one', () => {
    const el = document.createElement('main');
    draw(el, { name: 'case', id: '13' });
    expect(el.querySelectorAll('button.line')).toHaveLength(4);
    draw(el, { name: 'not-found' });
    expect(el.querySelectorAll('button.line')).toHaveLength(0);
  });

  it('R3.1-3: leaving the case list stops its listening to other tabs; stopping the app stops the route on screen', async () => {
    const stops: string[] = [];
    let listening = 0;
    const store = new Account(window, localKey(window));
    const subscribe = store.subscribe.bind(store);
    store.subscribe = (listener) => {
      listening++;
      const off = subscribe(listener);
      return () => {
        listening--;
        stops.push('list');
        off();
      };
    };
    stop();
    document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
    history.replaceState(null, '', '#/cases');
    stop = startApp(main(), window, store);
    expect(listening).toBe(1);
    await hashChange('#/case/05');
    expect(listening).toBe(0);
    await hashChange('#/cases');
    await hashChange('#/cases');
    expect(listening).toBe(1);
    stop();
    expect(listening).toBe(0);
    expect(stops).toHaveLength(3);
    stop = () => {};
  });

  it('stops listening when stopped', async () => {
    stop();
    history.replaceState(null, '', '#/case/07');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(main().querySelector('[data-testid="start"]')!.textContent).toBe('Penguins are');
  });
});
