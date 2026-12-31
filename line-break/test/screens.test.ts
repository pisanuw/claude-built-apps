// @vitest-environment jsdom
/** The home screen (AC-1, AC-14), the router (AC-29) and About (AC-34, AC-35), in jsdom. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRoute, hrefOf } from '../src/core/router';
import { LEVELS, solutionOf } from '../src/levels';
import { STORED, FONTS, PATTERNS } from '../src/ui/about';
import { TAGLINE } from '../src/ui/home';
import { all, clickWord, control, FakeStorage, go, mount, type Page } from './helpers/page';

let page: Page | null = null;
afterEach(() => {
  page?.app.destroy();
  page = null;
});

const withProgress = (levels: Record<string, unknown>) => {
  const s = new FakeStorage();
  s.map.set('line-break:progress', JSON.stringify({ v: 1, levels, tracked: [] }));
  return s;
};

describe('AC-1: the home screen', () => {
  it('shows the name, one sentence and "Play level 1", with no sign-in, email field, cookie notice or dialog', () => {
    page = mount('#/');
    expect(document.querySelector('h1')?.textContent).toBe('Line Break');
    expect(document.querySelector('.tagline')?.textContent).toBe(TAGLINE);
    expect(control('Play level 1').getAttribute('href')).toBe('#/level/w1-01');
    expect(all('input, dialog, form, [role="dialog"], iframe').length).toBe(0);
    expect(document.body.textContent).not.toMatch(/sign in|e-?mail|cookie/i);
  });

  it('lists the four worlds, Worlds 1 and 2 with 8 levels each, World 3 with 10, World 4 a link to #/rules', () => {
    page = mount('#/');
    const worlds = all('.worlds > li');
    expect(worlds.map((w) => w.querySelector('h2')?.textContent)).toEqual([
      'World 1: Monospace',
      'World 2: Stretch and shrink',
      'World 3: Hyphens and penalties',
      'World 4: Write the rule',
    ]);
    expect(all('.level-link', worlds[0]).length).toBe(8);
    expect(all('.level-link', worlds[1]).length).toBe(8);
    expect(all('.level-link', worlds[1])[0].getAttribute('href')).toBe('#/level/w2-01');
    expect(all('.level-link', worlds[2]).length).toBe(10);
    expect(all('.level-link', worlds[2])[0].getAttribute('href')).toBe('#/level/w3-01');
    // Milestone 5: World 4 is built, one screen for the rule (AC-65), with nothing submitted yet.
    expect(all('.soon').length).toBe(0);
    const rules = worlds[3].querySelector('a.rules-link');
    expect(rules?.getAttribute('href')).toBe('#/rules');
    expect(rules?.textContent).toBe('Write the ruleTen paragraphs, one programNot submitted yet');
  });
});

describe('AC-14: marks on the home screen, and Continue', () => {
  it('shows each solved level’s best mark and score, and "Continue" to the first unsolved level', () => {
    const s1 = solutionOf(LEVELS[0]);
    const s2 = solutionOf(LEVELS[1]);
    page = mount('#/', withProgress({
      'w1-01': { key: LEVELS[0].key, breaks: [], moves: 3, history: [], best: { key: LEVELS[0].key, answer: s1.optimum.answer, total: s1.optimum.total } },
      'w1-02': { key: LEVELS[1].key, breaks: [], moves: 3, history: [], best: { key: LEVELS[1].key, answer: s2.greedyAnswer, total: s2.greedyTotal } },
    }));
    const links = all('.level-link');
    expect(links[0].textContent).toContain(`Optimal · best ${s1.optimum.total}`);
    expect(links[1].textContent).toContain(`Set · best ${s2.greedyTotal}`);
    expect(links[2].textContent).toContain('Not set yet');
    expect(control('Continue').getAttribute('href')).toBe('#/level/w1-03');
    expect(() => control('Play level 1')).toThrow();
  });

  it('scores an old key’s best again if it is still allowed, and otherwise says "This level has changed" with no mark', () => {
    const s1 = solutionOf(LEVELS[0]);
    page = mount('#/', withProgress({
      'w1-01': { key: 'w1-01.00000000', breaks: [], moves: 3, history: [], best: { key: 'w1-01.00000000', answer: s1.optimum.answer, total: 1 } },
      'w1-02': { key: 'w1-02.00000000', breaks: [], moves: 3, history: [], best: { key: 'w1-02.00000000', answer: [1], total: 0 } },
    }));
    const links = all('.level-link');
    expect(links[0].textContent).toContain(`Optimal · best ${s1.optimum.total}`);
    expect(links[1].textContent).toContain('This level has changed');
    expect(links[1].querySelector('.mark')).toBeNull();
    expect(control('Continue').getAttribute('href')).toBe('#/level/w1-02');
  });

  it('says when stored progress cannot be read, and starts afresh', () => {
    const s = new FakeStorage();
    s.map.set('line-break:progress', '{not json');
    page = mount('#/', s);
    expect(document.querySelector('.note')?.textContent).toBe('Your saved progress could not be read, so the game starts afresh.');
    expect(control('Play level 1')).toBeTruthy();
  });

  it('shows the new mark after a level is solved and the player goes home', () => {
    page = mount('#/level/w1-01');
    solutionOf(LEVELS[0]).optimum.answer.forEach((k) => clickWord(k - 1));
    control('Set it').click();
    go('#/');
    expect(all('.level-link')[0].textContent).toContain('Optimal');
    expect(control('Continue').getAttribute('href')).toBe('#/level/w1-02');
  });

  it('offers "Play level 1" again once every level is solved', () => {
    const levels: Record<string, unknown> = {};
    for (const l of LEVELS) levels[l.id] = { key: l.key, breaks: [], moves: 1, history: [], best: { key: l.key, answer: solutionOf(l).optimum.answer, total: 0 } };
    page = mount('#/', withProgress(levels));
    expect(control('Play level 1')).toBeTruthy();
  });
});

describe('AC-29: the router', () => {
  it('parses every built route and sends anything else to "not here"', () => {
    expect(parseRoute('')).toEqual({ name: 'home' });
    expect(parseRoute('#/')).toEqual({ name: 'home' });
    expect(parseRoute('#/about')).toEqual({ name: 'about' });
    // Milestone 5: World 4's screen (its drawing: test/rules-page.test.ts).
    expect(parseRoute('#/rules')).toEqual({ name: 'rules' });
    expect(parseRoute('#/rules/')).toEqual({ name: 'notfound' });
    expect(hrefOf({ name: 'rules' })).toBe('#/rules');
    // Milestone 6: the instructor's screen, one class's results and a class link (their drawing: test/m6.test.ts).
    expect(parseRoute('#/teach')).toEqual({ name: 'teach' });
    expect(parseRoute('#/teach/0a1b2c3d-0000-4000-8000-00000000abcd')).toEqual({ name: 'teach', classId: '0a1b2c3d-0000-4000-8000-00000000abcd' });
    expect(parseRoute('#/class/abcdefgh')).toEqual({ name: 'class', code: 'abcdefgh' });
    for (const bad of ['#/teach/', '#/teach/x', '#/class/', '#/class/A']) expect(parseRoute(bad)).toEqual({ name: 'notfound' });
    for (const l of LEVELS) expect(parseRoute(`#/level/${l.id}`)).toEqual({ name: 'level', id: l.id });
    for (const bad of ['#/nowhere', '#/level/none', '#/level/', '#/level/w1-01/x', '#/about/', '#/LEVEL/w1-01', '#/level/w2-09', '#/level/w3-11', '#/level/w4-01'])
      expect(parseRoute(bad)).toEqual({ name: 'notfound' });
    expect(hrefOf({ name: 'level', id: 'w1-02' })).toBe('#/level/w1-02');
    expect(hrefOf({ name: 'about' })).toBe('#/about');
    expect(hrefOf({ name: 'home' })).toBe('#/');
  });

  it('opens each screen, "That page is not here" with "Back to the levels" for unknown routes, and focuses the heading', () => {
    page = mount('#/');
    const seen: string[] = [];
    for (const hash of ['#/about', ...LEVELS.map((l) => `#/level/${l.id}`), '#/nowhere', '#/level/none', '#/']) {
      go(hash);
      seen.push(`${page.app.route().name}:${document.querySelector('h1')?.textContent}`);
      expect(document.activeElement).toBe(document.querySelector('h1'));
    }
    expect(seen[0]).toBe('about:About Line Break');
    expect(seen.slice(1, 1 + LEVELS.length)).toEqual(LEVELS.map((l) => `level:${l.title}`));
    expect(seen.slice(1 + LEVELS.length)).toEqual(['notfound:That page is not here', 'notfound:That page is not here', 'home:Line Break']);
    go('#/nowhere');
    expect(control('Back to the levels').getAttribute('href')).toBe('#/');
    expect(document.title).toBe('Not here · Line Break');
  });

  it('returns to the screen before with Back', async () => {
    page = mount('#/');
    const changed = () => new Promise<void>((resolve) => window.addEventListener('hashchange', () => resolve(), { once: true }));
    let wait = changed();
    location.hash = '#/level/w1-03';
    await wait;
    expect(document.querySelector('h1')?.textContent).toBe('The best of times');
    wait = changed();
    location.hash = '#/about';
    await wait;
    wait = changed();
    history.back();
    await wait;
    expect(page.app.route()).toEqual({ name: 'level', id: 'w1-03' });
    expect(document.querySelector('h1')?.textContent).toBe('The best of times');
  });
});

describe('AC-34 and AC-35: About', () => {
  it('names each level’s source, the font and its licence', () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    for (const l of LEVELS) {
      expect(text).toContain(l.source.author);
      expect(text).toContain(l.source.work);
      expect(text).toContain(`first published ${l.source.published}`);
    }
    expect(text).toContain('IBM Plex Mono');
    expect(text).toContain('SIL Open Font License, version 1.1');
    expect(control('the licence').getAttribute('href')).toBe(FONTS[0].licenceFile);
    expect(text).toContain('no font or script comes from another site');
    // Milestone 2: World 2's typeface, its licence and its translated source; how badness is scored
    expect(text).toContain('IBM Plex Serif, by IBM Corp., under the SIL Open Font License, version 1.1');
    expect(all('a').filter((a) => a.textContent === 'the licence').map((a) => a.getAttribute('href'))).toEqual(FONTS.map((f) => f.licenceFile));
    expect(text).toContain('translated by Constance Garnett');
    expect(text).toContain('its badness is 100 × |r|³');
    expect(text).toContain('(10 + badness)² demerits');
  });

  it('names World 3’s hyphenation patterns, their authors and their licence, and explains the terms (AC-55)', () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    expect(text).toContain('World 3’s hyphenation points were found with TeX’s US English hyphenation patterns (the file hyph-en-us.tex of the hyph-utf8 package), by Frank M. Liang, Donald E. Knuth and Gerard D.C. Kuiken.');
    expect(text).toContain(`Their licence: “${PATTERNS.licence}”`);
    expect(fs.readFileSync('scripts/hyphenation/hyph-en-us.tex', 'utf8').replace(/\n%\s*/g, ' ')).toContain(PATTERNS.licence);
    expect(control('The licence and the authors').getAttribute('href')).toBe('licences/hyphenation-patterns.txt');
    expect(fs.existsSync(path.join('public', PATTERNS.licenceFile))).toBe(true);
    for (const s of ['at least 2 letters before a point and 3 after it', '50² = 2,500', '10,000 for the second of two hyphenated lines in a row', '5,000 for a hyphen before the last line', 'fitness class (tight, decent, loose or very loose)', '2,500 for a last line narrower than a quarter of the column', '“Rules of this level”'])
      expect(text).toContain(s);
  });

  it('says what is stored about visits and in the browser, for how long, who sees it and which processors receive it', () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    for (const sentence of Object.values(STORED)) expect(text).toContain(sentence);
    expect(STORED.visits).toMatch(/without cookies/);
    expect(STORED.visitsKept).toMatch(/no set end date/);
    expect(STORED.visitsKept).toMatch(/administrators/);
    expect(STORED.browser).toMatch(/never sent anywhere/);
    expect(STORED.browser).toMatch(/clearing this site’s data/);
    expect(STORED.browser).toMatch(/Anyone who uses this browser/);
    expect(STORED.processors).toMatch(/Netlify/);
    expect(STORED.processors).toMatch(/Cloudflare/);
    expect(STORED.processors).toMatch(/Supabase \(US East\)/);
    // the device id's sentence came with AC-15 in milestone 1b (S3-5 d); test/reveal.test.ts reads it
    expect(STORED.device).toMatch(/device id/);
  });
});
