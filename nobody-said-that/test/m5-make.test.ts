// @vitest-environment jsdom
/**
 * Milestone 5's changes to `#/make` under jsdom: the answer to a choice goes under the sentence pressed and is brought
 * into view with the focus left on the sentence (AC-52), a polite region present from the first draw names each choice
 * (AC-53, R4.1-2), and "Show me an example" never replaces the player's lines without their yes (AC-54). Positions in a
 * real browser are in e2e/m5.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { startApp } from '../src/ui/app';
import { DRAFT_KEY } from '../src/ui/make-view';
import { PENGUINS } from './fixtures';

const html = readFileSync('index.html', 'utf8');
let stop: () => void = () => {};

const main = () => document.getElementById('app') as HTMLElement;
const q = <T extends HTMLElement = HTMLElement>(s: string) => main().querySelector<T>(s)!;
const button = (name: string) => [...main().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const box = () => q<HTMLTextAreaElement>('[data-testid="notebook-box"]');
const type = (text: string) => {
  box().value = text;
  box().dispatchEvent(new Event('input', { bubbles: true }));
};
const untold = () => [...main().querySelectorAll<HTMLButtonElement>('[data-testid="untold"] button.untold-item')];
const announce = () => q('[data-testid="make-announce"]');
const ask = () => q('[data-testid="replace-ask"]');

function open(hash: string) {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash);
  stop = startApp(main());
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await import('../src/lib/hw-theme.js');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  open('#/make');
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe('AC-52 the answer to a choice is where the player pressed', () => {
  it('goes right under the sentence pressed, is brought into view when it is not, and the focus stays on the sentence', () => {
    const scroll = vi.fn();
    const before = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      HTMLElement.prototype.scrollIntoView = before;
    });
    const area = q('.chosen');
    // Below the window, as the first sentence's answer is under a long list (CR-6).
    area.getBoundingClientRect = () => ({ top: window.innerHeight + 300, bottom: window.innerHeight + 400 }) as DOMRect;
    button('Show me an example').click();
    const [first, last] = untold();
    first.focus();
    first.click();
    expect(first.nextElementSibling).toBe(area);
    expect(area.hidden).toBe(false);
    expect(scroll.mock.contexts).toEqual([area]);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(document.activeElement).toBe(first);
    // The last one: the answer moves under it.
    last.focus();
    last.click();
    expect(last.nextElementSibling).toBe(area);
    expect(area.querySelector('[data-testid="fewest"]')!.textContent).toBe('Fewest lines to cross out: 2.');
    expect(document.activeElement).toBe(last);
    // In view already: no scroll (the nearest case).
    area.getBoundingClientRect = () => ({ top: 100, bottom: 200 }) as DOMRect;
    first.click();
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('after an edit the answer goes back below the list, hidden, until a sentence is chosen again', () => {
    button('Show me an example').click();
    untold()[0].click();
    type(`${PENGUINS.lines.join('\n')}\nOwls hunt mice.`);
    const area = q('.chosen');
    expect(area.hidden).toBe(true);
    expect(area.parentElement!.classList.contains('make')).toBe(true);
  });
});

describe('AC-53 each choice is announced by a region that was on the page before the press', () => {
  it('is in the page from the first draw, polite, outside any hidden part, and changes at each choice, two with the same number included', () => {
    const region = announce();
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.closest('[hidden]')).toBeNull();
    expect(region.textContent).toBe('');
    button('Show me an example').click();
    expect(announce()).toBe(region);
    untold()[0].click();
    expect(region.textContent).toBe('Chosen: Penguins are birds that fly at night. Fewest lines to cross out: 1.');
    untold()[1].click();
    expect(region.textContent).toBe('Chosen: Swifts are birds that fly at night. Fewest lines to cross out: 2.');
    // The visible line is not a live region, so the choice is read once.
    expect(q('[data-testid="fewest"]').hasAttribute('aria-live')).toBe(false);
  });

  it('two sentences with the same fewest number still give two different texts', () => {
    type(['Penguins are birds that swim.', 'Owls are birds that fly at night.', 'Bats are animals that fly at night.', 'Penguins lay eggs.', 'Seals are animals that swim.'].join('\n'));
    const [a, b] = untold();
    a.click();
    const first = announce().textContent;
    expect(q('[data-testid="fewest"]').textContent).toBe('Fewest lines to cross out: 1.');
    b.click();
    expect(q('[data-testid="fewest"]').textContent).toBe('Fewest lines to cross out: 1.');
    expect(announce().textContent).toBe('Chosen: Seals are animals that fly at night. Fewest lines to cross out: 1.');
    expect(announce().textContent).not.toBe(first);
  });

  it('pressing the chosen sentence again changes nothing; an edit empties the region', () => {
    button('Show me an example').click();
    untold()[0].click();
    const text = announce().textContent;
    untold()[0].click();
    expect(announce().textContent).toBe(text);
    type('Owls hunt.');
    expect(announce().textContent).toBe('');
  });
});

describe('AC-54 "Show me an example" keeps the player\'s lines', () => {
  it('with an empty box it fills the box and saves it as the draft (D-56, R4.1-1)', () => {
    button('Show me an example').click();
    expect(box().value).toBe(PENGUINS.lines.join('\n'));
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe(PENGUINS.lines.join('\n'));
    expect(ask().hidden).toBe(true);
  });

  it('with lines in the box it asks in the page; "Keep my lines" leaves them, in the box and in the draft', () => {
    type('Owls hunt at night.\nBats sleep by day.');
    const example = button('Show me an example');
    example.click();
    expect(box().value).toBe('Owls hunt at night.\nBats sleep by day.');
    expect(ask().hidden).toBe(false);
    expect(ask().textContent).toContain('Replace your lines with the example?');
    expect(document.activeElement).toBe(button('Keep my lines'));
    button('Keep my lines').click();
    expect(ask().hidden).toBe(true);
    expect(box().value).toBe('Owls hunt at night.\nBats sleep by day.');
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('Owls hunt at night.\nBats sleep by day.');
    expect(document.activeElement).toBe(example);
  });

  it('"Replace them" is the yes: the example replaces the lines and becomes the draft', () => {
    type('Owls hunt at night.');
    button('Show me an example').click();
    button('Replace them').click();
    expect(box().value).toBe(PENGUINS.lines.join('\n'));
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe(PENGUINS.lines.join('\n'));
    expect(ask().hidden).toBe(true);
    expect(untold()).toHaveLength(2);
  });

  it('Escape, and typing in the box, close the question with the lines kept; a box of spaces counts as empty', () => {
    type('Owls hunt at night.');
    button('Show me an example').click();
    ask().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ask().hidden).toBe(true);
    button('Show me an example').click();
    type('Owls hunt at night.\nBats');
    expect(ask().hidden).toBe(true);
    expect(box().value).toBe('Owls hunt at night.\nBats');
    ask().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    type('  \n ');
    button('Show me an example').click();
    expect(box().value).toBe(PENGUINS.lines.join('\n'));
  });
});
