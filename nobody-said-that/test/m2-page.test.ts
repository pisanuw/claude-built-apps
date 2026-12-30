// @vitest-environment jsdom
/**
 * Milestone 2's page under jsdom: AC-14 (the words as buttons and their panel; S3-7 (b)), AC-15 (tries and
 * "Perfect."), AC-16 (the receipt), AC-17 (the memory control), AC-18's parts that need no layout (Escape, focus kept,
 * the polite region; R1.1-4), AC-46's scroll rule and AC-47's scroll to the top. Layout, touch and focus rings are in
 * e2e/m2.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Case } from '../src/core/cases';
import { startApp } from '../src/ui/app';
import { renderCase } from '../src/ui/case-view';
import { PENGUINS } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
let stop: () => void = () => {};

const main = () => document.getElementById('app') as HTMLElement;
const q = <T extends Element = HTMLElement>(sel: string) => main().querySelector<T>(sel)!;
const sentence = () => q('[data-testid="sentence"]');
const words = () => [...sentence().querySelectorAll<HTMLButtonElement>('button.word')];
const word = (name: string) => words().find((b) => b.getAttribute('aria-label') === name)!;
const line = (n: number) => q<HTMLButtonElement>(`button.line[data-line="${n}"]`);
const button = (name: string) => [...main().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const retrain = () => button('Retrain');
const panel = () => q('.panel');
const result = () => q('section.result');
const tries = () => q('[data-testid="tries"]').textContent;
const announce = () => q('[data-testid="announce"]').textContent;
const press = (...lines: number[]) => lines.forEach((n) => line(n).click());
const train = (...lines: number[]) => {
  press(...lines);
  retrain().click();
};
const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

function open(hash = '') {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash || '#');
  stop = startApp(main());
}

beforeEach(async () => {
  // Solves are kept in localStorage (AC-22); each test starts with none, so the home page is case 01.
  localStorage.clear();
  await import('../src/lib/hw-theme.js');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  open();
});
afterEach(() => stop());

describe('AC-14 the words of the sentence are buttons that open what the AI counted', () => {
  it('each word after the start words, and the final mark, is a button named "Why "<word>"?" or "Why does it stop here?"', () => {
    expect(sentence().textContent).toBe(PENGUINS.first);
    expect(words().map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
      ['birds', 'Why "birds"?'],
      ['that', 'Why "that"?'],
      ['fly', 'Why "fly"?'],
      ['at', 'Why "at"?'],
      ['night', 'Why "night"?'],
      ['.', 'Why does it stop here?'],
    ]);
    // The start words are not buttons.
    expect(sentence().firstChild!.textContent).toBe('Penguins are');
    expect(q('[data-testid="hint"]').textContent).toBe('Press a word to see why the AI chose it.');
    expect(q('[data-testid="hint"]').hidden).toBe(false);
  });

  it('is drawn as a button: underlined, in both themes (one rule, no theme override)', () => {
    const rule = css.match(/(?:^|\})\s*\.word\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/text-decoration:\s*underline/);
    expect(rule).toMatch(/text-decoration-thickness:\s*2px/);
    expect(css).not.toMatch(/data-theme[^{]*\.word/);
  });

  it('"fly" opens a panel: after "birds that", fly 2 times (chosen), swim 1 time', () => {
    const fly = word('Why "fly"?');
    expect(fly.getAttribute('aria-expanded')).toBe('false');
    expect(fly.getAttribute('aria-controls')).toBe(panel().id);
    expect(panel().hidden).toBe(true);
    fly.click();
    expect(panel().hidden).toBe(false);
    expect(fly.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(panel());
    expect(panel().querySelector('.panel-title')!.textContent).toBe('Why "fly"?');
    expect(panel().querySelector('[data-testid="panel-context"]')!.textContent).toBe('After "birds that", it counted:');
    expect([...panel().querySelectorAll('[data-testid="candidates"] li')].map((li) => li.textContent)).toEqual(['fly 2 times (chosen)', 'swim 1 time']);
    expect(panel().querySelector('li.chosen')!.textContent).toBe('fly 2 times (chosen)');
    expect(panel().textContent).not.toContain('A tie');
  });

  it('a tie says "A tie: the line higher up wins."; the end of the sentence is shown as "end of sentence"', () => {
    word('Why "at"?').click();
    expect([...panel().querySelectorAll('li')].map((li) => li.textContent)).toEqual(['at 1 time (chosen)', 'for 1 time']);
    expect(panel().querySelector('[data-testid="panel-note"]')!.textContent).toBe('A tie: the line higher up wins.');
    word('Why does it stop here?').click();
    expect(panel().querySelector('[data-testid="panel-context"]')!.textContent).toBe('After "at night", it counted:');
    expect([...panel().querySelectorAll('li')].map((li) => li.textContent)).toEqual(['end of sentence 1 time (chosen)']);
    expect(panel().querySelector('[data-testid="panel-note"]')).toBeNull();
    // Opening one word closes the other.
    expect(word('Why "at"?').getAttribute('aria-expanded')).toBe('false');
  });

  it('counts from the lines it was last trained on, not from the lines crossed out since', () => {
    train(3);
    expect(sentence().textContent).toBe('Penguins are birds that swim.');
    // Line 2 crossed out after the training: the panel still counts it.
    press(2);
    word('Why "swim"?').click();
    expect([...panel().querySelectorAll('li')].map((li) => li.textContent)).toEqual(['swim 1 time (chosen)', 'fly 1 time']);
    expect(panel().querySelector('[data-testid="panel-note"]')!.textContent).toBe('A tie: the line higher up wins.');
  });

  it('before the case is solved the panel names no line numbers (and after it, neither)', () => {
    // "A tie: the line higher up wins." names a line but no number.
    const numbered = /\blines? \d|\bline (one|two|three|four)\b/i;
    for (const w of words()) {
      w.click();
      expect(panel().textContent).not.toMatch(numbered);
      expect(panel().textContent!.replace(/\d+ times?/g, '')).not.toMatch(/\d/);
    }
    train(2);
    for (const w of words()) {
      w.click();
      expect(panel().textContent).not.toMatch(numbered);
      expect(panel().textContent!.replace(/\d+ times?/g, '')).not.toMatch(/\d/);
    }
  });

  it('S3-7 (b): "I don\'t know anything about that." is plain text, with no button and no hint', () => {
    train(1);
    expect(sentence().textContent).toBe("I don't know anything about that.");
    expect(words()).toHaveLength(0);
    expect(sentence().querySelector('button')).toBeNull();
    expect(q('[data-testid="hint"]').hidden).toBe(true);
    // Back to a sentence: buttons and the hint again.
    button('Start over').click();
    expect(words()).toHaveLength(6);
    expect(q('[data-testid="hint"]').hidden).toBe(false);
  });

  it('the "…" of a sentence cut at 20 words says "It stopped after 20 words."', () => {
    const loop: Case = { id: '01', chapter: 1, start: 'one two', lines: ['one two one two one two three.'], best: 1, why: 'x' };
    renderCase(main(), loop);
    expect(sentence().textContent!.endsWith('…')).toBe(true);
    const mark = word('Why does it stop here?');
    expect(mark.textContent).toBe('…');
    mark.click();
    expect(panel().querySelector('[data-testid="panel-note"]')!.textContent).toBe('It stopped after 20 words.');
    expect(panel().querySelector('[data-testid="panel-context"]')!.textContent).toBe('After "one two", it counted:');
    // The top candidate was not written, so nothing is marked chosen.
    expect(panel().querySelector('li.chosen')).toBeNull();
    expect(words()).toHaveLength(19);
  });

  it('Escape closes the panel and gives the focus back to the word; so do "Close" and a second press', () => {
    const fly = word('Why "fly"?');
    fly.click();
    key(panel(), 'Escape');
    expect(panel().hidden).toBe(true);
    expect(fly.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(fly);
    // Escape from the word itself, with the panel open.
    fly.click();
    fly.focus();
    key(fly, 'Escape');
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(fly);
    // Escape with nothing open does nothing.
    key(fly, 'Escape');
    expect(document.activeElement).toBe(fly);
    fly.click();
    [...panel().querySelectorAll('button')].find((b) => b.textContent === 'Close')!.click();
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(fly);
    fly.click();
    fly.click();
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(fly);
  });

  it('"Retrain" and "Start over" close an open panel', () => {
    word('Why "fly"?').click();
    train(4);
    expect(panel().hidden).toBe(true);
    word('Why "fly"?').click();
    button('Start over').click();
    expect(panel().hidden).toBe(true);
  });
});

describe('AC-15 tries', () => {
  it('counts the presses that retrain since the case was opened; "Start over" does not reset it; an unavailable press does not count', () => {
    expect(tries()).toBe('Tries: 0');
    retrain().click();
    expect(tries()).toBe('Tries: 0');
    train(4);
    expect(tries()).toBe('Tries: 1');
    button('Start over').click();
    expect(tries()).toBe('Tries: 1');
    train(1);
    expect(tries()).toBe('Tries: 2');
    // Opening the case again starts again.
    open('#/case/07');
    open('#/');
    expect(tries()).toBe('Tries: 0');
  });

  it('a solved result reads "You crossed out K. Best possible: P. Tries: N." and adds "Perfect." when K equals P', () => {
    train(4);
    press(4);
    train(2);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 2. Perfect.');
    button('Start over').click();
    train(2, 4);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 2. Best possible: 1. Tries: 3.');
  });

  it('stops at 999: 999 presses read "999", the 1000th "999+"', () => {
    for (let i = 0; i < 999; i++) train(4);
    expect(tries()).toBe('Tries: 999');
    train(4);
    expect(tries()).toBe('Tries: 999+');
    train(4);
    expect(tries()).toBe('Tries: 999+');
    press(4);
    train(2);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 999+. Perfect.');
  });
});

describe('AC-16 the receipt', () => {
  it('"Every piece of it came from a true line": each word of the first sentence with its lines, as text', () => {
    const receipt = q('section.receipt');
    expect(result().contains(receipt)).toBe(true);
    expect(receipt.querySelector('h2')!.textContent).toBe('Every piece of it came from a true line');
    expect(receipt.querySelector('.receipt-sentence')!.textContent).toBe(PENGUINS.first);
    expect([...receipt.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '"birds" after "Penguins are": line 1',
      '"that" after "are birds": lines 1, 2, 3',
      '"fly" after "birds that": lines 2, 3',
      '"at" after "that fly": line 2',
      '"night" after "fly at": line 2',
    ]);
  });

  it('shows only once the case is solved, and stays the first sentence\'s whatever was crossed out', () => {
    expect(result().hidden).toBe(true);
    train(3);
    expect(result().hidden).toBe(false);
    expect(q('.receipt-sentence').textContent).toBe(PENGUINS.first);
  });
});

describe('AC-17 "What if it remembered more?"', () => {
  it('shows what the AI says from the full notebook with a memory of 1 to 5; the puzzle stays as it was', () => {
    train(3);
    const details = q<HTMLDetailsElement>('details.memory');
    expect(details.querySelector('summary')!.textContent).toBe('What if it remembered more?');
    details.open = true;
    const select = q<HTMLSelectElement>('[data-testid="memory"]');
    expect([...select.options].map((o) => [o.value, o.textContent])).toEqual([
      ['1', '1 word'],
      ['2', '2 words'],
      ['3', '3 words'],
      ['4', '4 words'],
      ['5', '5 words'],
    ]);
    expect(select.value).toBe('2');
    const said = () => q('[data-testid="memory-sentence"]').textContent;
    expect(said()).toBe('Penguins are birds that fly at night.');
    const before = { sentence: sentence().textContent, crossed: [...main().querySelectorAll('button.line[aria-pressed="true"]')].length, tries: tries() };
    const expected = { 1: 'Penguins are birds that fly at night.', 2: 'Penguins are birds that fly at night.', 3: 'Penguins are birds that fly at night.', 4: 'Penguins are birds that swim.', 5: 'Penguins are birds that swim.' };
    for (const [m, text] of Object.entries(expected)) {
      select.value = m;
      select.dispatchEvent(new Event('change'));
      expect(said(), `memory ${m}`).toBe(text);
      expect(details.textContent).toContain(`remembering ${m === '1' ? '1 word' : `${m} words`}, it says:`);
    }
    expect({ sentence: sentence().textContent, crossed: [...main().querySelectorAll('button.line[aria-pressed="true"]')].length, tries: tries() }).toEqual(before);
    expect(result().hidden).toBe(false);
  });
});

describe('AC-18 and R1.1-4 the polite region, and the focus after "Retrain"', () => {
  it('announces each retrain, also a second one with the same sentence and message (case 07)', () => {
    open('#/case/07');
    // From the first draw it holds the AI's sentence (CR-2 (a)); a region's first content is not announced.
    expect(announce()).toBe('Whales are animals that breathe through gills.');
    train(2);
    const once = announce();
    expect(once).toBe('Whales are animals that breathe through gills. It still says that. Tries: 1.');
    press(2);
    train(3);
    expect(q('[data-testid="message"]').textContent).toBe('It still says that.');
    expect(announce()).not.toBe(once);
    expect(announce()).toBe('Whales are animals that breathe through gills. It still says that. Tries: 2.');
  });

  it('the region is apart from the word buttons, so their names are not read in place of the words', () => {
    const region = q('[data-testid="announce"]');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.querySelector('button')).toBeNull();
    expect(sentence().closest('[aria-live]')).toBeNull();
  });

  it('the focus stays on "Retrain" after it is pressed', () => {
    press(2);
    retrain().focus();
    retrain().click();
    expect(document.activeElement).toBe(retrain());
  });
});

describe('AC-46 and R2.1-2 the solved result\'s head is brought into view only when it is not wholly there', () => {
  /** Runs `fn` with the result head's box placed at `head` (the other boxes at 0) and returns the scrolled elements. */
  function withBoxes(head: { top: number; bottom: number }, fn: () => void): Element[] {
    const calls: Element[] = [];
    const original = HTMLElement.prototype.scrollIntoView;
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      calls.push(this);
    };
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      return (this.classList.contains('result-head') ? head : { top: 0, bottom: 0 }) as DOMRect;
    };
    try {
      fn();
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
    return calls;
  }
  const h = () => window.innerHeight;

  it('the head below the screen (a 375 by 667 phone): scrolled into view, nearest', () => {
    expect(withBoxes({ top: h() + 30, bottom: h() + 180 }, () => train(3))).toEqual([q('.result-head')]);
  });

  it('the named case: the first line in view, "Why it was false" and "Next case" below (390 by 844): scrolled', () => {
    expect(withBoxes({ top: h() - 60, bottom: h() + 90 }, () => train(2))).toEqual([q('.result-head')]);
  });

  it('the nearest case the old code got right: the whole head in view (1280 by 800): nothing moves', () => {
    expect(withBoxes({ top: h() - 200, bottom: h() - 40 }, () => train(2))).toEqual([]);
  });

  it('above the screen: scrolled; and nothing at all for a retrain that does not solve', () => {
    expect(withBoxes({ top: -120, bottom: 20 }, () => train(3))).toEqual([q('.result-head')]);
    button('Start over').click();
    expect(withBoxes({ top: h() + 30, bottom: h() + 180 }, () => train(4))).toEqual([]);
  });
});

describe('AC-47 a route opened after the first opens at the top, focus on its heading', () => {
  it('scrolls to the top and focuses the heading on "Next case" and on every later route, not on the first load', () => {
    const scrollTo = window.scrollTo as unknown as ReturnType<typeof vi.fn>;
    expect(scrollTo).not.toHaveBeenCalled();
    // R2.1-1: Back and Forward must not put back an old scroll position after the route is drawn.
    expect(history.scrollRestoration).toBe('manual');
    train(2);
    history.replaceState(null, '', '#/case/07');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(document.activeElement).toBe(q('h1'));
    history.replaceState(null, '', '#/nowhere');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(document.activeElement!.textContent).toBe('Nothing here.');
  });
});

describe('R2.1-3 "Start over" is read by the polite region', () => {
  it('says that it started over and what the AI says again', () => {
    train(2);
    expect(announce()).toBe('Penguins are birds that swim. Fixed. Now it says only what line 1 says. Tries: 1.');
    button('Start over').click();
    expect(announce()).toBe('Started over. It says: Penguins are birds that fly at night.');
    // The nearest case: a retrain after it is read as before.
    train(4);
    expect(announce()).toBe('Penguins are birds that fly at night. It still says that. Tries: 2.');
  });
});

describe('R2.1-4 and CR-2 the sentence as one text, before its word buttons, in every state', () => {
  it('the polite region holds the current sentence from the first draw, after each retrain and after "Start over"', () => {
    const region = q('[data-testid="announce"]');
    expect(region.classList.contains('visually-hidden')).toBe(true);
    expect(region.compareDocumentPosition(sentence()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(announce()).toBe(PENGUINS.first);
    // The visible sentence is unchanged: its text is still the sentence alone.
    expect(sentence().textContent).toBe(PENGUINS.first);
    train(2);
    expect(announce()).toBe('Penguins are birds that swim. Fixed. Now it says only what line 1 says. Tries: 1.');
    button('Start over').click();
    // Nothing of the last retrain is left: no sentence or message the page no longer shows (CR-2 (b)).
    expect(announce()).not.toMatch(/swim|Fixed|Tries/);
    expect(announce()).toContain(PENGUINS.first);
    train(1);
    expect(announce()).toBe("I don't know anything about that. It still has to answer. Put a line back. Tries: 2.");
  });
});

describe('R2.1-5 the tries kept for a record', () => {
  it('triesKept stops at 999; triesShown reads "999+" above it', async () => {
    const { triesKept, triesShown } = await import('../src/core/messages');
    expect([1, 998, 999, 1000, 5000].map(triesKept)).toEqual([1, 998, 999, 999, 999]);
    expect([1, 999, 1000].map(triesShown)).toEqual(['1', '999', '999+']);
  });
});
