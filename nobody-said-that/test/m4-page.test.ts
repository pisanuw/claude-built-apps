// @vitest-environment jsdom
/**
 * Milestone 4's page under jsdom: `#/make` (AC-24 to AC-27: the box, the example, rule errors by line, "Things nobody
 * said", the fewest lines, "Make a link", the draft kept for the tab), a friend's link (AC-28: the banner, the intro,
 * the receipt's heading, the result's links, nothing kept), a broken link (AC-29, AC-30), and AC-51's "Copied" brought
 * into view. Layout and the real clipboard are in e2e/m4.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { encodeNotebook, linkFor } from '../src/core/link';
import { PROGRESS_KEY } from '../src/core/progress';
import { startApp } from '../src/ui/app';
import { DRAFT_KEY } from '../src/ui/make-view';
import { reveal } from '../src/ui/share';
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
const problems = () => [...main().querySelectorAll('[data-testid="problems"] li')].map((li) => li.textContent);
const URL = 'https://nobody-said-that.hintwise.org/#/p/';

function open(hash = '') {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash || '#');
  stop = startApp(main());
}
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const setNavigator = (props: Record<string, unknown>) => {
  for (const [k, v] of Object.entries(props)) Object.defineProperty(navigator, k, { value: v, configurable: true, writable: true });
};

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
  for (const k of ['share', 'clipboard']) delete (navigator as unknown as Record<string, unknown>)[k];
});

describe('AC-24 #/make opens with the box, the sentence and the example', () => {
  it('shows a labelled box, "Write true sentences that share some words." and "Show me an example"; nothing else yet', () => {
    expect(q('h1').textContent).toBe('Make your own');
    expect(main().textContent).toContain('Write true sentences that share some words.');
    expect(box().tagName).toBe('TEXTAREA');
    expect(main().querySelector(`label[for="${box().id}"]`)!.textContent).toBe('Your notebook, one sentence a line');
    expect(button('Show me an example')).toBeDefined();
    // An empty box: the instruction and the example only (section 4).
    expect(q('[data-testid="problems"]').hidden).toBe(true);
    expect(q('section.untold').hidden).toBe(true);
    expect(q('.chosen').hidden).toBe(true);
  });

  it('"Show me an example" fills the box with the Penguins lines and lists what nobody said', () => {
    button('Show me an example').click();
    expect(box().value).toBe(PENGUINS.lines.join('\n'));
    expect(untold().map((b) => b.textContent)).toEqual(['Penguins are birds that fly at night.', 'Swifts are birds that fly at night.']);
  });

  it('names each line that breaks a rule by its line in the box, and computes nothing below until all pass', () => {
    type('Owls hunt at night.\nOwls\n\nBats hunt at night, mostly.\nCats hunt.');
    expect(problems()).toEqual([
      'Line 2: it has 1 word; a line needs 2 to 12.',
      'Line 4: use only letters, digits, apostrophes, hyphens and spaces, with at most one period at the end.',
    ]);
    expect(q('section.untold').hidden).toBe(true);
    expect(untold()).toEqual([]);
    type('Owls hunt.\nBats hunt.');
    expect(problems()).toEqual(['Write 3 to 16 sentences, one a line. This has 2.']);
    // Fixed: the problems go, and the list comes.
    type(PENGUINS.lines.join('\n'));
    expect(q('[data-testid="problems"]').hidden).toBe(true);
    expect(untold()).toHaveLength(2);
  });

  it('a decomposed "é" and a double space are normalised before the checks and in the link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    type('Cafe\u0301s  sell coffee and cake.\nShops sell coffee and tea.\nShops sell tea in boxes.\nCafe\u0301s open early.');
    expect(problems()).toEqual([]);
    // "Cafés sell" says line 1 again; "Shops sell" says what nobody said.
    expect(untold().map((b) => b.textContent)).toEqual(['Shops sell coffee and cake.']);
    untold()[0].click();
    button('Make a link').click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());
    const lines = ['Caf\u00e9s sell coffee and cake.', 'Shops sell coffee and tea.', 'Shops sell tea in boxes.', 'Caf\u00e9s open early.'];
    expect(writeText).toHaveBeenCalledWith(linkFor('Shops sell', lines));
  });

  it('the draft survives a reload (sessionStorage), and an empty box removes it', () => {
    type('Owls hunt at night.\nBats');
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('Owls hunt at night.\nBats');
    open('#/make');
    expect(box().value).toBe('Owls hunt at night.\nBats');
    expect(problems()).toHaveLength(2);
    type('');
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    // Nothing of the draft is in localStorage.
    expect(Object.keys(localStorage)).not.toContain(DRAFT_KEY);
  });

  it('with sessionStorage blocked, the page still works, for this page only', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    open('#/make');
    button('Show me an example').click();
    expect(untold()).toHaveLength(2);
    type('');
    expect(box().value).toBe('');
  });
});

describe('AC-25 "Things nobody said"', () => {
  it('under the list: "Nobody said these. Some may still be true: send one that is false."', () => {
    button('Show me an example').click();
    expect(q('section.untold h2').textContent).toBe('Things nobody said');
    expect(q('[data-testid="untold-note"]').textContent).toBe('Nobody said these. Some may still be true: send one that is false.');
  });

  it('with none: "It only repeats your lines. Try two sentences that share two words in a row."', () => {
    type('Owls hunt at night.\nBats sleep by day.\nCats purr.');
    expect(untold()).toEqual([]);
    expect(q('[data-testid="untold-note"]').textContent).toBe('It only repeats your lines. Try two sentences that share two words in a row.');
  });
});

describe('AC-26 and AC-27 a chosen sentence, its fewest lines and "Make a link"', () => {
  it('shows the fewest lines and "Make a link"; the link is copied, with "Copied"', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    button('Show me an example').click();
    untold()[1].click();
    expect(untold().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    // "Swifts are birds that fly at night.": lines 1 and 2 must go, so that "that fly" leads only to line 3's "for".
    expect(q('[data-testid="fewest"]').textContent).toBe('Fewest lines to cross out: 2.');
    untold()[0].click();
    expect(q('[data-testid="fewest"]').textContent).toBe('Fewest lines to cross out: 1.');
    button('Make a link').click();
    await vi.waitFor(() => expect(q('[data-testid="share-status"]').textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith(`${URL}${encodeNotebook('Penguins are', PENGUINS.lines)}`);
  });

  it('uses the share sheet where there is one, as AC-23 does', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share });
    button('Show me an example').click();
    untold()[0].click();
    button('Make a link').click();
    await vi.waitFor(() => expect(share).toHaveBeenCalledWith({ text: `${URL}${encodeNotebook('Penguins are', PENGUINS.lines)}` }));
  });

  it('when the solver answers "more than 4": "Too tangled to share: it takes more than 4 lines." and no link', () => {
    type(['Penguins are birds that swim.', ...['Owls', 'Swifts', 'Geese', 'Crows', 'Eagles', 'Robins'].map((w) => `${w} are birds that fly.`)].join('\n'));
    expect(untold()[0].textContent).toBe('Penguins are birds that fly.');
    untold()[0].click();
    expect(q('[data-testid="fewest"]').textContent).toBe('Too tangled to share: it takes more than 4 lines.');
    expect(button('Make a link').hidden).toBe(true);
    // The nearest case: one vote fewer, and the link is offered.
    type(['Penguins are birds that swim.', ...['Owls', 'Swifts', 'Geese', 'Crows', 'Eagles'].map((w) => `${w} are birds that fly.`)].join('\n'));
    untold()[0].click();
    expect(q('[data-testid="fewest"]').textContent).toBe('Fewest lines to cross out: 4.');
    expect(button('Make a link').hidden).toBe(false);
  });

  it('a change to the box drops the choice, and a copy that answers after it writes nothing', async () => {
    let answer: () => void = () => {};
    setNavigator({ clipboard: { writeText: vi.fn(() => new Promise<void>((r) => (answer = r))) } });
    button('Show me an example').click();
    untold()[0].click();
    button('Make a link').click();
    type(`${PENGUINS.lines.join('\n')}\nOwls hunt mice.`);
    expect(q('.chosen').hidden).toBe(true);
    answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(q('[data-testid="share-status"]').textContent).toBe('');
  });
});

describe('AC-28 a friend\'s link', () => {
  const code = () => encodeNotebook('Penguins are', PENGUINS.lines);

  it('plays as a case with the banner, the intro, the fewest lines computed here, and no "why" or "Send to a friend"', () => {
    open(`#/p/${code()}`);
    expect(q('[data-testid="banner"]').textContent).toBe('Someone wrote these lines and sent them to you. HintWise did not write or check them.');
    expect(q('.intro').textContent).toBe('This tiny AI has read only the lines below. What it just said is in none of them.');
    expect(q('.case-label').textContent).toBe("A friend's case");
    expect(q('[data-testid="sentence"]').textContent).toBe('Penguins are birds that fly at night.');
    expect(main().querySelectorAll('button.line')).toHaveLength(4);
    line(2).click();
    retrain().click();
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 1. Best possible: 1. Tries: 1. Perfect.');
    expect(q('section.receipt h2').textContent).toBe('Every piece of it came from one of the lines');
    expect(main().querySelector('details.memory')).not.toBeNull();
    expect([...q('.result-actions').children].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Make your own', '#/make'],
      ['Play case 1', '#/case/01'],
    ]);
    expect(main().querySelector('[data-testid="why"]')).toBeNull();
    expect(main().textContent).not.toContain('Why it was false');
    expect(main().textContent).not.toContain('Send to a friend');
    expect(main().textContent).not.toContain('Next case');
    // Progress is kept for the book's cases only (section 5).
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('"Perfect." only when K equals P, and the word panel and tries work as in a case', () => {
    open(`#/p/${code()}`);
    line(2).click();
    line(3).click();
    retrain().click();
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 2. Best possible: 1. Tries: 1.');
    [...main().querySelectorAll<HTMLButtonElement>('button.word')][0].click();
    expect(q('.panel').hidden).toBe(false);
  });

  it('the book\'s case still has its "why", "Next case" and "Send to a friend" (the nearest case)', () => {
    open('#/case/01');
    expect(main().querySelector('[data-testid="banner"]')).toBeNull();
    line(2).click();
    retrain().click();
    expect([...q('.result-actions').children].map((a) => a.textContent)).toEqual(['Next case', 'Send to a friend']);
    expect(q('[data-testid="why"]').textContent).toBe('Penguins cannot fly.');
    expect(q('section.receipt h2').textContent).toBe('Every piece of it came from a true line');
  });

  const line = (n: number) => q<HTMLButtonElement>(`button.line[data-line="${n}"]`);
  const retrain = () => button('Retrain');
});

describe('AC-29 and AC-30 a broken link', () => {
  it.each([
    ['cut off', () => encodeNotebook('Penguins are', PENGUINS.lines).slice(0, -5)],
    ['empty', () => ''],
    ['an s of one word', () => encodeNotebook('Penguins', PENGUINS.lines)],
    ['markup in a line', () => encodeNotebook('Penguins are', ['<img src=x onerror=alert(1)> are here.', ...PENGUINS.lines])],
  ])('%s: "This link is broken. Ask for a new one." with "Play case 1" and "Make your own"', (_, code) => {
    open(`#/p/${code()}`);
    expect(q('h1').textContent).toBe('This link is broken. Ask for a new one.');
    expect([...main().querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Play case 1', '#/case/01'],
      ['Make your own', '#/make'],
    ]);
    // Nothing of the link reaches the page.
    expect(main().querySelector('img')).toBeNull();
    expect(main().querySelectorAll('button.line')).toHaveLength(0);
  });

  it('a route opened later focuses the broken page\'s heading, as every route does (AC-47)', () => {
    open('#/');
    go('#/p/zz');
    expect(document.activeElement).toBe(q('h1'));
  });
});

describe('AC-51 "Copied" is brought into view', () => {
  it('scrolls the least that shows it when it is outside the window, and not otherwise', () => {
    const target = document.createElement('p');
    document.body.append(target);
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    const at = (top: number, bottom: number) => (target.getBoundingClientRect = () => ({ top, bottom }) as DOMRect);
    at(window.innerHeight - 8, window.innerHeight + 18);
    reveal(target, window);
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    at(-10, 16);
    reveal(target, window);
    expect(scroll).toHaveBeenCalledTimes(2);
    at(100, 126);
    reveal(target, window);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it('a case\'s "Copied" goes through it; the focus stays where it was', async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const scroll = vi.fn();
    const before = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    onTestFinished(() => {
      HTMLElement.prototype.scrollIntoView = before;
    });
    open('#/case/01');
    q<HTMLButtonElement>('button.line[data-line="2"]').click();
    button('Retrain').click();
    const send = button('Send to a friend');
    send.focus();
    const status = q('[data-testid="share-status"]');
    status.getBoundingClientRect = () => ({ top: window.innerHeight - 8, bottom: window.innerHeight + 18 }) as DOMRect;
    send.click();
    await vi.waitFor(() => expect(status.textContent).toBe('Copied'));
    expect(scroll.mock.contexts.at(-1)).toBe(status);
    expect(document.activeElement).toBe(send);
  });
});
