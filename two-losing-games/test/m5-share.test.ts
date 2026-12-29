// @vitest-environment jsdom
/**
 * Milestone 5's "Send it on" in jsdom: "Copy link to this pattern" (AC-36), "Challenge a friend" (AC-37) and the
 * game's four events through a fake `window.hintwise.track` (AC-39), with About's sentence about them. The link
 * preview of the built page (AC-38) is in test/site.test.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exactForPattern } from '../src/core/drift';
import { challengeText, HOME, patternLink, PLAIN_CHALLENGE } from '../src/core/share';
import { allStrategyForms } from '../src/core/strategy';
import { formatDrift, verdictOf } from '../src/core/verdict';
import { LIST_KEY } from '../src/lib/device-list';
import { track } from '../src/lib/track';
import { EVENTS_SENTENCE } from '../src/ui/about';
import { mountApp, type App, type AppOptions } from '../src/ui/app';
import { COPIED, COPY_BY_HAND } from '../src/ui/share';
import { ANN, fakeAccount } from './m4-account';

const html = readFileSync('index.html', 'utf8');
let app: App;
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const byName = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as HTMLButtonElement;
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** Section 3's "contains no pattern". */
const NO_PATTERN = /\b[AB]{2,20}\b/;

let written: string[] = [];
let clipboard: { writeText: (t: string) => Promise<void> } | undefined;
let listeners: EventListenerOrEventListenerObject[] = [];
const addListener = window.addEventListener.bind(window);
const dropListener = window.removeEventListener.bind(window);

const mount = (opts: AppOptions = {}) => {
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
  app = mountApp(document.getElementById('app')!, { yieldToPaint: () => Promise.resolve(), newSeed: () => 77, ...opts });
  return app;
};

beforeEach(() => {
  vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: EventListenerOrEventListenerObject, o?: AddEventListenerOptions) => {
    if (type === 'storage') listeners.push(fn);
    addListener(type, fn, o);
  }) as never);
  window.scrollTo = () => undefined;
  localStorage.clear();
  history.replaceState(null, '', '/');
  written = [];
  clipboard = {
    writeText: (t: string) => {
      written.push(t);
      return Promise.resolve();
    },
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clipboard });
  delete window.hintwise;
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of listeners) dropListener('storage', fn);
  listeners = [];
  delete window.hintwise;
});

describe('AC-36 "Copy link to this pattern"', () => {
  it('copies the live address of the shown run, with the seed only when it is not 1, and says "Copied."', async () => {
    mount();
    expect($('.send-on').hidden).toBe(true);
    await app.run('ABB');
    expect($('.send-on').hidden).toBe(false);
    byName('Copy link to this pattern').click();
    await settle();
    expect(written).toEqual(['https://two-losing-games.hintwise.org/#/p/ABB']);
    expect($('.share-pattern .copy-status').textContent).toBe(COPIED);
    expect($('.share-pattern .copy-status').getAttribute('role')).toBe('status');
    // "New luck": the seed is in the link; a new run takes the old "Copied." away.
    byName('New luck').click();
    await settle();
    expect($('.share-pattern .copy-status').textContent).toBe('');
    byName('Copy link to this pattern').click();
    await settle();
    expect(written[1]).toBe('https://two-losing-games.hintwise.org/#/p/ABB/77');
    expect(patternLink('AABB', 1)).toBe(`${HOME}#/p/AABB`);
    expect(patternLink('AABB', 999999)).toBe(`${HOME}#/p/AABB/999999`);
  });

  it('another form: a lower-case link with a seed (#/p/bab/12) copies the run as shown, in capitals', async () => {
    mount();
    await app.route('#/p/bab/12');
    byName('Copy link to this pattern').click();
    await settle();
    expect(written).toEqual(['https://two-losing-games.hintwise.org/#/p/BAB/12']);
  });

  it('with no clipboard, or one the browser refuses, the link is shown selected', async () => {
    clipboard = undefined;
    mount();
    await app.run('AAB');
    byName('Copy link to this pattern').click();
    await settle();
    const box = $<HTMLTextAreaElement>('.share-pattern .copy-box');
    expect(box.hidden).toBe(false);
    expect(box.value).toBe('https://two-losing-games.hintwise.org/#/p/AAB');
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length]);
    expect($('.share-pattern .copy-status').textContent).toBe(COPY_BY_HAND);
    clipboard = { writeText: () => Promise.reject(new Error('denied')) };
    await app.run('ABB');
    expect(box.hidden).toBe(true);
    byName('Copy link to this pattern').click();
    await settle();
    expect(box.hidden).toBe(false);
    expect(box.value).toBe('https://two-losing-games.hintwise.org/#/p/ABB');
  });
});

describe('AC-37 "Challenge a friend"', () => {
  it('names the best exact drift of the saved patterns, says each game alone loses, ends with the home address, and names no pattern', async () => {
    localStorage.setItem(LIST_KEY, '["AAB","ABB","A"]');
    mount();
    byName('Challenge a friend').click();
    await settle();
    const text = written[0];
    expect(text).toBe(`Two games that each lose chips when played alone. I mixed them and my chips climb by +57.4 per 1,000 turns, exactly. Can you beat that? ${HOME}`);
    expect(text.endsWith(HOME)).toBe(true);
    expect(text).not.toMatch(NO_PATTERN);
    expect(text.toLowerCase()).not.toContain('abb');
    expect($('.share-challenge .copy-status').textContent).toBe(COPIED);
  });

  it('for every climbing strategy form of up to 10 letters as the best, the text holds neither it, in any letter case, nor any pattern', () => {
    const climbers = allStrategyForms(10).filter((f) => verdictOf(exactForPattern(f).drift) === 'Climbs');
    expect(climbers.length).toBeGreaterThan(100);
    for (const best of climbers) {
      const text = challengeText([best]);
      expect(text, best).toContain(formatDrift(exactForPattern(best).drift));
      expect(text, best).not.toMatch(NO_PATTERN);
      expect(text.toLowerCase(), best).not.toContain(best.toLowerCase());
    }
  });

  it('with no climbing pattern it says the plain challenge and the address; with none saved the button is not shown', async () => {
    localStorage.setItem(LIST_KEY, '["A","B","AB"]');
    mount();
    byName('Challenge a friend').click();
    await settle();
    expect(written).toEqual([`${PLAIN_CHALLENGE} ${HOME}`]);
    expect(PLAIN_CHALLENGE).toBe('Two games that each lose chips. Can you mix them so they win?');
    localStorage.clear();
    mount();
    expect($('.share-challenge').hidden).toBe(true);
    await app.run('B');
    expect($('.share-challenge').hidden).toBe(false);
  });

  it("another form: signed in, it names the best of the account's list, not of this browser's", async () => {
    const acc = fakeAccount();
    acc.db.set(ANN.id, { patterns: new Map([['AAB', 'x']]), visit: null });
    localStorage.setItem(LIST_KEY, '["ABABB"]');
    acc.startAs(ANN);
    mount({ account: acc.link });
    await settle();
    byName('Challenge a friend').click();
    await settle();
    expect(written[0]).toContain('+9.2 per 1,000 turns');
    expect(written[0]).not.toContain('+65.2');
  });
});

describe("AC-39 the game's events", () => {
  it('runs, a goal, the reveal and two copies send only the four events, and no prop holds a pattern, seed, name or email', async () => {
    const sent: [string, Record<string, unknown> | undefined][] = [];
    window.hintwise = { track: (name, props) => void sent.push([name, props]) };
    mount();
    await app.run('A');
    await app.run('ABB', 4242);
    byName('Copy link to this pattern').click();
    await settle();
    byName('Challenge a friend').click();
    await settle();
    byName('Why does that work?').click();
    await app.run('AABBB');
    expect(sent).toEqual([
      ['pattern_run', { length: 1, verdict: 'Sinks' }],
      ['pattern_run', { length: 3, verdict: 'Climbs' }],
      ['goal_solved', { goal: 'G1' }],
      ['why_shown', undefined],
      ['link_copied', { kind: 'pattern' }],
      ['link_copied', { kind: 'challenge' }],
      ['pattern_run', { length: 5, verdict: 'Climbs' }],
    ]);
    const names = new Set(['pattern_run', 'goal_solved', 'why_shown', 'link_copied']);
    for (const [name, props] of sent) {
      expect(names.has(name)).toBe(true);
      for (const v of Object.values(props ?? {})) {
        expect(String(v)).not.toMatch(/^[AB]{1,20}$|\b[AB]{2,20}\b|@|4242/);
      }
    }
    // Section 6's other personal data never reaches a prop: no key but these.
    expect(new Set(sent.flatMap(([, p]) => Object.keys(p ?? {})))).toEqual(new Set(['length', 'verdict', 'goal', 'kind']));
  });

  it('the nearest case: a goal solved on a load (not announced) and a pattern already listed send no goal_solved; a "Barely moves" verdict is sent as such', async () => {
    const sent: string[] = [];
    window.hintwise = { track: (name, props) => void sent.push(`${name} ${JSON.stringify(props ?? {})}`) };
    localStorage.setItem(LIST_KEY, '["ABB"]');
    mount();
    expect(sent).toEqual(['why_shown {}']);
    await app.run('BAB');
    await app.run('AAABBB');
    expect(sent).toEqual(['why_shown {}', 'pattern_run {"length":3,"verdict":"Climbs"}', 'pattern_run {"length":6,"verdict":"Barely moves"}']);
  });

  it('another form: without the script, or with one that throws, the game runs and nothing breaks; About says the events sentence', async () => {
    mount();
    await app.run('ABB');
    expect($('.result .verdict').textContent).toBe('Climbs');
    window.hintwise = {
      track: () => {
        throw new Error('blocked');
      },
    };
    await app.run('AAB');
    expect($('.result .verdict').textContent).toBe('Climbs');
    expect(() => track({ name: 'why_shown' })).not.toThrow();
    expect(EVENTS_SENTENCE).toBe('Four game events are counted too: a run\'s length and verdict, a goal solved, the reveal shown and a link copied.');
    await app.route('#/about');
    const visits = [...document.querySelectorAll('.about .stored li')].find((li) => li.textContent!.startsWith('Visit counts.'))!;
    expect(visits.textContent!.endsWith(EVENTS_SENTENCE)).toBe(true);
  });
});
