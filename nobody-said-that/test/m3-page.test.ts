// @vitest-environment jsdom
/**
 * Milestone 3's page under jsdom: AC-21 (the case list and a case number that does not exist), AC-22 (progress kept
 * in this browser, the home page's first unsolved case, a blocked storage), AC-23 ("Send to a friend"), the carried
 * findings R2.1-3 and R2.2-1 with AC-48 and AC-49, and the order of the case's parts that AC-50's layout relies on.
 * Layout, the accessibility tree and the real clipboard are checked in e2e/m3.spec.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASES } from '../src/core/cases';
import { shareText } from '../src/core/messages';
import { PROGRESS_KEY } from '../src/core/progress';
import { fewest } from '../src/core/solver';
import { startApp } from '../src/ui/app';

const html = readFileSync('index.html', 'utf8');
let stop: () => void = () => {};

const main = () => document.getElementById('app') as HTMLElement;
const q = <T extends HTMLElement = HTMLElement>(s: string) => main().querySelector<T>(s)!;
const sentence = () => q('[data-testid="sentence"]');
const line = (n: number) => q<HTMLButtonElement>(`button.line[data-line="${n}"]`);
const button = (name: string) => [...main().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
const retrain = () => button('Retrain');
const result = () => q('section.result');
const announce = () => q('[data-testid="announce"]').textContent;
const label = () => q('.case-label').textContent;
const train = (...lines: number[]) => {
  lines.forEach((n) => line(n).click());
  retrain().click();
};
const bestSet = (id: string) => (fewest(CASES.find((c) => c.id === id)!.lines, CASES.find((c) => c.id === id)!.start).sets as number[][])[0];
const stored = () => JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? 'null') as unknown;

/** Opens the page afresh, as a reload does: a new app over the same storage. */
function open(hash = '') {
  stop();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  history.replaceState(null, '', hash || '#');
  stop = startApp(main());
}

/** A route change on the open page. */
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};

beforeEach(async () => {
  localStorage.clear();
  await import('../src/lib/hw-theme.js');
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  open();
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe('AC-21 the case list, #/cases', () => {
  it('lists the 24 cases by chapter, each a link to #/case/<id> marked "Not solved yet", with "Solved 0 of 24"', () => {
    go('#/cases');
    expect(q('h1').textContent).toBe('Cases');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
    const chapters = [...main().querySelectorAll('section.chapter')];
    expect(chapters.map((s) => s.querySelector('h2')!.textContent)).toEqual([
      'Chapter 1: One bad vote',
      'Chapter 2: Outvoted',
      'Chapter 3: One lie hides another',
      'Chapter 4: Big notebooks',
    ]);
    const links = chapters.map((s) => [...s.querySelectorAll('a')].map((a) => a.getAttribute('href')));
    expect(links).toEqual([0, 1, 2, 3].map((k) => CASES.slice(k * 6, k * 6 + 6).map((c) => `#/case/${c.id}`)));
    const first = main().querySelector('a.case-link')!;
    expect(first.querySelector('.case-link-name')!.textContent).toBe('Case 1');
    expect(first.querySelector('.case-link-start')!.textContent).toBe('Penguins are …');
    expect([...main().querySelectorAll('[data-testid="mark"]')].map((m) => m.textContent)).toEqual(Array(24).fill('Not solved yet'));
    expect(main().querySelectorAll('[data-testid="record"]')).toHaveLength(0);
  });

  it('marks a solved case "Solved" and one solved with the best number of lines "Perfect", with its record', () => {
    open('#/case/07');
    train(2, 3, 4);
    open('#/case/01');
    train(2);
    go('#/cases');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 2 of 24');
    const item = (id: string) => q(`a[data-case="${id}"]`);
    expect(item('01').querySelector('[data-testid="mark"]')!.textContent).toBe('Perfect');
    expect(item('01').querySelector('[data-testid="record"]')!.textContent).toBe('Crossed out 1 (best 1), tries: 1.');
    expect(item('07').querySelector('[data-testid="mark"]')!.textContent).toBe('Solved');
    expect(item('07').querySelector('[data-testid="record"]')!.textContent).toBe('Crossed out 3 (best 2), tries: 1.');
    expect(item('02').querySelector('[data-testid="mark"]')!.textContent).toBe('Not solved yet');
    expect(item('01').classList.contains('perfect')).toBe(true);
    expect(item('07').classList.contains('solved')).toBe(true);
  });

  it('each link opens its case', () => {
    go('#/cases');
    const link = q<HTMLAnchorElement>('a[data-case="19"]');
    go(link.getAttribute('href')!);
    expect(label()).toBe('Case 19');
    expect(q('[data-testid="start"]').textContent).toBe('Lions are');
    expect(document.activeElement).toBe(q('h1'));
  });

  it('draws again when another tab changes the progress, and stops listening when the route changes', () => {
    go('#/cases');
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '03': { lines: 1, tries: 2 } } }));
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS_KEY }));
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 1 of 24');
    expect(q('a[data-case="03"] [data-testid="mark"]').textContent).toBe('Perfect');
    go('#/case/05');
    const before = main().innerHTML;
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS_KEY }));
    expect(main().innerHTML).toBe(before);
  });

  it('R3.1-2: a redraw from another tab keeps the focus on the link that had it, with its new mark', () => {
    go('#/cases');
    q<HTMLAnchorElement>('a[data-case="12"]').focus();
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '03': { lines: 1, tries: 2 }, '12': { lines: 3, tries: 4 } } }));
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS_KEY }));
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 2 of 24');
    const now = document.activeElement as HTMLElement;
    expect(now.getAttribute('data-case')).toBe('12');
    expect(now.isConnected).toBe(true);
    expect(now.querySelector('[data-testid="mark"]')!.textContent).toBe('Solved');
    // Another form: a clear of the whole storage (key null) does the same.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect((document.activeElement as HTMLElement).getAttribute('data-case')).toBe('12');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 0 of 24');
  });

  it('R3.1-2, the nearest case: with the focus outside the list (its heading), a redraw leaves it there', () => {
    go('#/cases');
    expect(document.activeElement).toBe(q('h1'));
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS_KEY }));
    expect(document.activeElement).toBe(q('h1'));
  });

  it('the top bar\'s "Cases" link is marked as the current page on the list only', () => {
    const link = document.querySelector('header.top-bar nav a')!;
    expect(link.textContent).toBe('Cases');
    expect(link.hasAttribute('aria-current')).toBe(false);
    go('#/cases');
    expect(link.getAttribute('aria-current')).toBe('page');
    go('#/case/02');
    expect(link.hasAttribute('aria-current')).toBe(false);
  });

  it.each(['#/case/99', '#/case/00', '#/case/25', '#/case/1', '#/case/abc'])('%s says "There is no case with that number." with a link to the list', (hash) => {
    open(hash);
    expect(q('h1').textContent).toBe('There is no case with that number.');
    const link = q<HTMLAnchorElement>('a');
    expect(link.getAttribute('href')).toBe('#/cases');
    expect(link.textContent).toBe('See all cases');
    expect(main().querySelectorAll('button.line')).toHaveLength(0);
  });

  it('the nearest routes still work: an existing case opens, and another path says "Nothing here."', () => {
    open('#/case/24');
    expect(label()).toBe('Case 24');
    expect(main().querySelectorAll('button.line')).toHaveLength(14);
    open('#/nowhere');
    expect(q('h1').textContent).toBe('Nothing here.');
  });
});

describe('AC-22 progress kept in this browser', () => {
  it('a solve is stored with its fewest lines and tries, and is still marked after a reload', () => {
    train(3);
    expect(stored()).toEqual({ solves: { '01': { lines: 1, tries: 1 } } });
    open('#/cases');
    expect(q('a[data-case="01"] [data-testid="mark"]').textContent).toBe('Perfect');
    expect(q('a[data-case="01"] [data-testid="record"]').textContent).toBe('Crossed out 1 (best 1), tries: 1.');
  });

  it('keeps the better of two solves of a case: fewer lines, then fewer tries', () => {
    open('#/case/07');
    train(2, 3, 4);
    expect(stored()).toEqual({ solves: { '07': { lines: 3, tries: 1 } } });
    // Line 4 back: two lines out, a better record.
    train(4);
    expect(result().hidden).toBe(false);
    expect(stored()).toEqual({ solves: { '07': { lines: 2, tries: 2 } } });
    // A later solve with as many lines and more tries is not better.
    button('Start over').click();
    train(2, 4);
    expect(stored()).toEqual({ solves: { '07': { lines: 2, tries: 2 } } });
  });

  it('a retrain that does not solve stores nothing', () => {
    train(4);
    train(1);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('the home page opens the first unsolved case', () => {
    expect(label()).toBe('Case 1');
    train(2);
    open();
    expect(label()).toBe('Case 2');
    expect(q('[data-testid="start"]').textContent).toBe('Bats are');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
    // Solving 02 and 04 leaves 03 first.
    open('#/case/04');
    train(...bestSet('04'));
    open('#/case/02');
    train(...bestSet('02'));
    open();
    expect(label()).toBe('Case 3');
  });

  it('with every case solved, the home page opens case 01 with "You have solved all 24."', () => {
    const all = Object.fromEntries(CASES.map((c) => [c.id, { lines: c.best, tries: 1 }]));
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: all }));
    open();
    expect(label()).toBe('Case 1');
    expect(q('[data-testid="case-note"]').textContent).toBe('You have solved all 24.');
    // Good news, in the success colour (D-105).
    expect(q('[data-testid="case-note"]').classList.contains('failed')).toBe(false);
    // The nearest case: one left unsolved opens it, with no note.
    delete all['24'];
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: all }));
    open();
    expect(label()).toBe('Case 24');
    expect(main().querySelector('[data-testid="case-note"]')).toBeNull();
  });

  it('every case can be solved, in turn, from "Next case" (01 to 24 and back to 01), and the list then says 24 of 24', () => {
    for (const c of CASES) {
      expect(label()).toBe(`Case ${Number(c.id)}`);
      train(...bestSet(c.id));
      expect(result().hidden, c.id).toBe(false);
      go(q('.result-actions a').getAttribute('href')!);
    }
    expect(label()).toBe('Case 1');
    go('#/cases');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 24 of 24');
    expect([...main().querySelectorAll('[data-testid="mark"]')].every((m) => m.textContent === 'Perfect')).toBe(true);
  });

  it('with localStorage blocked, every case can still be played, and this page remembers what was solved', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    open();
    expect(label()).toBe('Case 1');
    for (const c of CASES) {
      go(`#/case/${c.id}`);
      train(...bestSet(c.id));
      expect(result().hidden, c.id).toBe(false);
    }
    go('#/cases');
    expect(q('[data-testid="solved-count"]').textContent).toBe('Solved 24 of 24');
    go('#/');
    expect(q('[data-testid="case-note"]').textContent).toBe('You have solved all 24.');
  });

  it('a damaged key does not stop the game: the home page is case 01 and a solve writes a good key', () => {
    localStorage.setItem(PROGRESS_KEY, '{"solves": oops');
    open();
    expect(label()).toBe('Case 1');
    train(2);
    expect(stored()).toEqual({ solves: { '01': { lines: 1, tries: 1 } } });
  });
});

describe('AC-23 "Send to a friend"', () => {
  const setNavigator = (props: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(props)) Object.defineProperty(navigator, k, { value: v, configurable: true, writable: true });
  };
  afterEach(() => {
    for (const k of ['share', 'clipboard']) delete (navigator as unknown as Record<string, unknown>)[k];
  });
  const share = () => button('Send to a friend');
  const status = () => q('[data-testid="share-status"]');
  const field = () => q<HTMLTextAreaElement>('[data-testid="share-text"]');
  const URL = 'https://nobody-said-that.hintwise.org/#/case/';

  it('the text: "Nobody Said That, case N: crossed out K (best P), tries: T. <address>/#/case/NN"', () => {
    expect(shareText('01', 1, 1, 3)).toBe(`Nobody Said That, case 1: crossed out 1 (best 1), tries: 3. ${URL}01`);
    expect(shareText('24', 5, 4, 1000)).toBe(`Nobody Said That, case 24: crossed out 5 (best 4), tries: 999+. ${URL}24`);
    expect(shareText('07', 2, 2, 999)).toBe(`Nobody Said That, case 7: crossed out 2 (best 2), tries: 999. ${URL}07`);
  });

  it('holds no line, word or line number of the answer: only the template and four numbers, for every case', () => {
    const template = /^Nobody Said That, case (\d{1,2}): crossed out (\d{1,2}) \(best (\d)\), tries: (\d{1,3}\+?)\. https:\/\/nobody-said-that\.hintwise\.org\/#\/case\/(\d{2})$/;
    for (const c of CASES) {
      const set = bestSet(c.id);
      const text = shareText(c.id, set.length, c.best, 7);
      expect(text).toMatch(template);
      const answer = set.map((n) => c.lines[n - 1]);
      for (const l of answer) expect(text).not.toContain(l.replace(/\.$/, ''));
      // No word of the answer's lines, beyond the template's own words.
      const own = new Set(['nobody', 'said', 'that', 'case', 'crossed', 'out', 'best', 'tries']);
      for (const w of answer.flatMap((l) => l.toLowerCase().replace(/\.$/, '').split(' '))) if (!own.has(w)) expect(text.toLowerCase().split(/[^a-z']+/)).not.toContain(w);
    }
  });

  it('uses the share sheet where navigator.share exists, with the text of this solve', async () => {
    const shareFn = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share: shareFn, clipboard: { writeText } });
    train(4);
    train(2);
    share().click();
    await vi.waitFor(() => expect(shareFn).toHaveBeenCalledTimes(1));
    expect(shareFn).toHaveBeenCalledWith({ text: `Nobody Said That, case 1: crossed out 2 (best 1), tries: 2. ${URL}01` });
    expect(writeText).not.toHaveBeenCalled();
    expect(status().textContent).toBe('');
  });

  it('a share sheet closed by the player does nothing more; one that fails falls back to copying', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ share: vi.fn().mockRejectedValue(new DOMException('Share canceled', 'AbortError')), clipboard: { writeText } });
    train(2);
    share().click();
    await vi.waitFor(() => expect(navigator.share).toHaveBeenCalled());
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
    setNavigator({ share: vi.fn().mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError')) });
    share().click();
    await vi.waitFor(() => expect(status().textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith(`Nobody Said That, case 1: crossed out 1 (best 1), tries: 1. ${URL}01`);
  });

  it('without navigator.share, copies the text and shows "Copied"', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    open('#/case/13');
    train(1, 3);
    share().click();
    await vi.waitFor(() => expect(status().textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith(`Nobody Said That, case 13: crossed out 2 (best 2), tries: 1. ${URL}13`);
    expect(status().getAttribute('role')).toBe('status');
    // A new solve starts with no "Copied" left from the last one.
    button('Start over').click();
    train(1, 4);
    expect(status().textContent).toBe('');
  });

  it('when copying fails, shows the text selected, with the focus on it', async () => {
    setNavigator({ clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    train(2);
    expect(q('.share-fallback').hidden).toBe(true);
    share().click();
    await vi.waitFor(() => expect(q('.share-fallback').hidden).toBe(false));
    const text = `Nobody Said That, case 1: crossed out 1 (best 1), tries: 1. ${URL}01`;
    expect(field().value).toBe(text);
    expect(field().readOnly).toBe(true);
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, text.length]);
    expect(status().textContent).toBe('');
  });

  it('with no clipboard at all, shows the text too', async () => {
    train(2);
    share().click();
    await vi.waitFor(() => expect(q('.share-fallback').hidden).toBe(false));
  });

  it('above 999 tries the text reads "999+", and 999 is what is stored', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    for (let i = 0; i < 1000; i++) {
      line(4).click();
      retrain().click();
    }
    // 1,000 presses left line 4 as it was: one line out, on the 1,001st try.
    train(2);
    expect(stored()).toEqual({ solves: { '01': { lines: 1, tries: 999 } } });
    share().click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toBe(`Nobody Said That, case 1: crossed out 1 (best 1), tries: 999+. ${URL}01`);
  });

  it('R3.1-3: the text is the solve the result shows, even after one more line is crossed out without "Retrain"', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setNavigator({ clipboard: { writeText } });
    train(4);
    train(2);
    expect(q('[data-testid="result-line"]').textContent).toBe('You crossed out 2. Best possible: 1. Tries: 2.');
    line(3).click();
    share().click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText).toHaveBeenCalledWith(`Nobody Said That, case 1: crossed out 2 (best 1), tries: 2. ${URL}01`);
  });

  it('R3.1-3: a copy that answers after "Start over" shows no "Copied"; one that fails after leaving the case shows nothing', async () => {
    let answer: (ok: boolean) => void = () => {};
    const writeText = vi.fn(() => new Promise<void>((resolve, reject) => (answer = (ok) => (ok ? resolve() : reject(new Error('denied'))))));
    setNavigator({ clipboard: { writeText } });
    train(2);
    share().click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    button('Start over').click();
    answer(true);
    await vi.waitFor(() => expect(writeText.mock.results[0].value).resolves.toBeUndefined());
    await Promise.resolve();
    expect(status().textContent).toBe('');
    // The nearest case: solved again and copied, "Copied" shows.
    train(3);
    share().click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    answer(true);
    await vi.waitFor(() => expect(status().textContent).toBe('Copied'));
    // Another form: a copy that fails after the player opened another route; the old case's text box stays hidden.
    share().click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(3));
    const [oldFallback, oldField] = [q('.share-fallback'), field()];
    go('#/cases');
    answer(false);
    await vi.waitFor(() => expect(writeText.mock.results[2].value).rejects.toThrow('denied'));
    await Promise.resolve();
    await Promise.resolve();
    expect(oldFallback.hidden).toBe(true);
    expect(oldField.value).toBe('');
    expect(document.activeElement).not.toBe(oldField);
  });

  it('a share that answers after the player moved on writes nothing to the new page', async () => {
    let resolve: () => void = () => {};
    setNavigator({ share: vi.fn(() => new Promise<void>((r) => (resolve = r))), clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    train(2);
    share().click();
    button('Start over').click();
    resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(status().textContent).toBe('');
  });
});

describe('R2.2-1 and AC-48: "I don\'t know anything about that." is read once', () => {
  it('the visible copy is hidden from screen readers in that state only, since the polite region holds the words', () => {
    expect(sentence().hasAttribute('aria-hidden')).toBe(false);
    train(1);
    expect(sentence().textContent).toBe("I don't know anything about that.");
    expect(sentence().getAttribute('aria-hidden')).toBe('true');
    expect(announce()).toBe("I don't know anything about that. It still has to answer. Put a line back. Tries: 1.");
    // The nearest case: back to a sentence of word buttons, which are read again.
    line(1).click();
    train(2);
    expect(sentence().hasAttribute('aria-hidden')).toBe(false);
    train(1);
    button('Start over').click();
    expect(sentence().hasAttribute('aria-hidden')).toBe(false);
  });
});

describe('R2.1-3 and AC-49: what "Start over" leaves in the polite region', () => {
  it('says what was done and what the AI says, nothing that goes stale ("Every line is back")', () => {
    train(2);
    button('Start over').click();
    expect(announce()).toBe('Started over. It says: Penguins are birds that fly at night.');
    // Crossing a line out again leaves it true: it started over, and the AI still says that.
    line(3).click();
    expect(announce()).not.toMatch(/Every line|swim|Fixed|Tries/);
  });

  it('a second "Start over" in a row changes the region\'s text, so it is read again; so does a third', () => {
    train(2);
    button('Start over').click();
    const first = announce();
    line(3).click();
    button('Start over').click();
    expect(announce()).toBe('Started over again. It says: Penguins are birds that fly at night.');
    expect(announce()).not.toBe(first);
    expect(line(3).getAttribute('aria-pressed')).toBe('false');
    button('Start over').click();
    expect(announce()).toBe(first);
    // After a retrain, "Start over" begins again from "Started over.".
    train(2);
    button('Start over').click();
    expect(announce()).toBe(first);
  });
});

describe('the case\'s parts in reading order (AC-50\'s layout keeps the order)', () => {
  it('sentence, task and lines, then Retrain, Start over and the tries, then the result; the actions apart from the lines', () => {
    const order = ['section.ai', '.notebook', '.actions', 'section.result'].map((s) => q(s));
    for (let i = 1; i < order.length; i++) expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...q('.case').children].map((e) => e.className)).toEqual(['case-label', '', 'intro', 'ai-area', 'notebook', 'actions', 'result']);
    // The AI's section alone in its wrapper, which bounds where it may stick (R3.1-1).
    expect([...q('.ai-area').children]).toEqual([q('section.ai')]);
    expect(q('.notebook').contains(retrain())).toBe(false);
    expect(q('.actions').contains(retrain())).toBe(true);
    expect([...q('.result-actions').children].map((e) => e.textContent)).toEqual(['Next case', 'Send to a friend']);
  });
});
