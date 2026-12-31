// @vitest-environment jsdom
/**
 * The About page and the signed-out home's short introduction (owner, 20 December 2026; D-124, D-125): the page's
 * sections and headings in order, the library's count, levels, puzzles and what each practises read from the registry,
 * the numbers from limits.json, the honest limits, none of AC-57's words, the short introduction's lines and its link,
 * and the helpers. The pages around them (the route, the order beside the join box, the links below every page) are in
 * test/app.test.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import limits from '../src/core/limits.json' with { type: 'json' };
import { ABOUT } from '../src/core/messages';
import { LIBRARY, type LibraryPuzzle } from '../src/engine';
import { aboutPage, aboutSections, countWord, listWords, shortIntro } from '../src/ui/about';

const draw = (library?: readonly LibraryPuzzle[]) => {
  const root = document.createElement('main');
  root.append(...aboutSections(library));
  document.body.replaceChildren(root);
  return root;
};
const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ');

afterEach(() => document.body.replaceChildren());

describe('D-124, D-125: the About page', () => {
  it('has six regions, each named by its h2, and the library has an h3 per level, in order', () => {
    const root = draw();
    const sections = [...root.querySelectorAll('section')];
    expect(sections.map((s) => s.querySelector('h2')?.textContent)).toEqual(['Who it is for', 'How a season works', 'The puzzle library', 'Your own puzzles', 'Good to know', 'What it does not do']);
    for (const s of sections) expect(document.getElementById(s.getAttribute('aria-labelledby') ?? '')?.tagName).toBe('H2');
    expect([...root.querySelectorAll('#intro-library ~ h3, section h3')].map((x) => x.textContent)).toEqual(['Level 1: first steps', 'Level 2: building up', 'Level 3: a stretch']);
  });

  it('says who it is for: organisers by kind, and players 13 or older with a nickname, never their email', () => {
    const t = words(draw().querySelector('section')!);
    for (const s of ['CS instructors', 'teaching assistants', 'coding-club advisers', '13 or older', 'They sign in, then join with a code and a nickname; their group never sees their email.']) expect(t).toContain(s);
    // Review RI.1: no sentence says a player needs no email.
    expect(t).not.toContain('nickname, never their email');
  });

  it('a season in four steps, naming the warm-up, the join code, own inputs and a board by days and streaks, never speed', () => {
    const steps = [...draw().querySelectorAll('section[aria-labelledby="intro-steps"] ol > li')].map(words);
    expect(steps).toHaveLength(4);
    expect(steps.join(' ')).toMatch(/warm-up season: one puzzle, Lantern Row, open at once for \d+ days.*join code.*their own input.*almost never work for them.*streaks, never speed/);
    // Review RI.4: the warm-up's length is limits.json's, which is the length the database gives it (0001_init.sql).
    expect(steps[0]).toContain(`open at once for ${limits.warmUpDays} days`);
    const sql = readFileSync(path.join(__dirname, '../supabase/migrations/0001_init.sql'), 'utf8');
    expect(sql).toMatch(new RegExp(`'library', 'p01', 'Lantern Row', 2, now\\(\\), now\\(\\) \\+ interval '${limits.warmUpDays} days'`));
    expect(steps.join(' ')).not.toMatch(/first puzzle|is wrong/);
  });

  it('the library: its count in words, two at each of three levels, every puzzle under its level with its blurb and what it practises', () => {
    const root = draw();
    const lib = root.querySelector('section[aria-labelledby="intro-library"]')!;
    expect(words(lib)).toContain(`${countWord(LIBRARY.length)} original puzzles, two at each of three levels`);
    expect(LIBRARY).toHaveLength(6);
    // Review RI.5 (a): the lead's "Each has two stages" holds for every library puzzle.
    expect(words(lib)).toContain('Each has two stages');
    expect(LIBRARY.every((p) => p.stages.length === 2 && p.example.answers.length === 2)).toBe(true);
    for (const level of [1, 2, 3] as const) {
      const list = lib.querySelector(`ul[aria-labelledby="intro-level-${level}"]`)!;
      const mine = LIBRARY.filter((p) => p.level === level);
      expect(mine).toHaveLength(2);
      expect([...list.querySelectorAll('li > strong')].map((x) => x.textContent)).toEqual(mine.map((p) => p.title));
      for (const p of mine) {
        expect(words(list)).toContain(p.blurb);
        expect(words(list)).toContain(`Practises ${listWords(p.concepts)}.`);
      }
    }
    expect([...lib.querySelectorAll('li > strong')].map((x) => x.textContent)).toEqual(['Lantern Row', 'Bakery Queue', 'Seed Trays', 'Postcard Swaps', 'Stepping Stones', 'Vault Clock']);
  });

  it('your own puzzles, and the numbers from limits.json: the pairs, and the retention default and range', () => {
    const t = words(draw());
    expect(t).toContain(`a CSV file of up to ${limits.uploadPairsMax} inputs with their answers`);
    expect(t).toContain(`${limits.retentionDaysDefault} days after the group's last puzzle closes, in any of its seasons, or the number of days the organiser picks (${limits.retentionDaysMin} to ${limits.retentionDaysMax})`);
    expect(t).not.toMatch(/\{\w+\}/);
  });

  it('the honest limits: AI help it cannot stop, the published solvers, no grading, no reminders (the sign-in code is the only email)', () => {
    const t = words(draw().querySelector('section[aria-labelledby="intro-limits"]')!);
    expect(t).toContain('cannot stop a player asking an AI for help');
    expect(t).toContain("The library's solvers are published with the app's source, so per-player inputs stop answers being shared, not a player who runs one.");
    expect(t).toContain('grades no one');
    expect(t).toContain('It sends no reminders or news: the only email is the sign-in code, if you choose it');
    // Review RI.1: nothing on the page says it sends no email at all, beside the emailed sign-in code.
    expect(words(draw())).not.toMatch(/sends no email/);
  });

  it('level 3 says that trying everything is too slow, not that a plain loop is (review RI.2: Stepping Stones is a plain loop)', () => {
    const t = words(draw().querySelector('section[aria-labelledby="intro-library"]')!);
    expect(t).toContain('trying every possibility, or every step, is far too slow for some answers');
    expect(t).not.toMatch(/plain loop/);
  });

  it('its sections hold no control and no link; the page is its h1, the promise, the sections and one link home', () => {
    expect(draw().querySelectorAll('a, button, input, select, textarea, [tabindex]')).toHaveLength(0);
    const root = document.createElement('main');
    root.append(...aboutPage('The promise.'));
    expect(root.firstElementChild?.tagName).toBe('H1');
    expect(root.firstElementChild?.textContent).toBe('About Term Puzzle Season');
    expect(root.querySelector('p.promise')?.textContent).toBe('The promise.');
    expect([...root.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Back to the home page', '#/']]);
    expect(root.querySelectorAll('section')).toHaveLength(6);
  });

  it("none of AC-57's words, whole and in any case, and no star glyph", () => {
    const t = words(draw());
    for (const w of ['advent', 'aoc', 'price', 'pay', 'payment', 'waitlist', 'part 1', 'part 2']) expect(t).not.toMatch(new RegExp(`\\b${w}\\b`, 'i'));
    expect(t).not.toMatch(/[\u2605\u2606\u2B50$]/u);
    expect(JSON.stringify(ABOUT)).not.toMatch(/\bdecember\b/i);
  });

  it('a library with one level draws only that level; a count beyond twelve is written in digits', () => {
    const one = LIBRARY.filter((p) => p.level === 3);
    const root = draw(one);
    expect([...root.querySelectorAll('h3')].map((x) => x.textContent)).toEqual(['Level 3: a stretch']);
    expect(words(root)).toContain('Two original puzzles');
    expect(countWord(13)).toBe('13');
    expect(countWord(0)).toBe('No');
  });

  it('the short introduction: who it is for, the count of puzzles at three levels or your own, free, and the link to the About page', () => {
    const el = shortIntro();
    document.body.replaceChildren(el);
    expect(el.querySelector('h2')?.textContent).toBe('In short');
    const lines = [...el.querySelectorAll('li')].map(words);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('CS instructors, teaching assistants and coding-club advisers, and their players, 13 or older');
    expect(lines[1]).toContain(`${countWord(LIBRARY.length)} original puzzles at three levels`);
    expect(lines[1]).toContain('or puzzles of your own from a CSV file');
    expect(lines[2]).toMatch(/^Free and ungraded\./);
    expect(new Set(LIBRARY.map((p) => p.level)).size).toBe(3);
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['About Term Puzzle Season', '#/about']]);
    for (const w of ['advent', 'aoc', 'price', 'pay', 'payment', 'waitlist']) expect(words(el)).not.toMatch(new RegExp(`\\b${w}\\b`, 'i'));
    expect(words(shortIntro(LIBRARY.slice(0, 4)))).toContain('Four original puzzles');
  });

  it('listWords: none, one, two and three', () => {
    expect(listWords([])).toBe('');
    expect(listWords(['loops'])).toBe('loops');
    expect(listWords(['a', 'b'])).toBe('a and b');
    expect(listWords(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
