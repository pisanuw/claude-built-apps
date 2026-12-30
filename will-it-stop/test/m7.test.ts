// @vitest-environment jsdom
/**
 * Milestone 7, "Launch text": the About page and Today's link to it (CR-11, AC-53), the link preview and each screen's
 * browser title (CR-12, AC-54). The privacy note's new paragraphs (CR-9, CR-10) are tested with the note, in m5.test.ts.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { encodeProgram } from '../src/core/challenge';
import { LOAN_TO, replay, START_CHIPS, STAKES } from '../src/core/chips';
import { todaysFive } from '../src/core/day';
import { ABOUT, MSG } from '../src/core/messages';
import { programSentences } from '../src/core/render';
import { judge as judgeHere } from '../src/core/referee';
import type { KV } from '../src/lib/day-store';
import { mountApp, routeOf, SCREEN_TITLES, titleOf, type App } from '../src/ui/app';
import type { Judge } from '../src/ui/judge';
import type { Schedule } from '../src/ui/run';
import { F } from './fixtures';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
const NOW = Date.parse('2026-12-26T12:00:00Z');
const noClock: Schedule = () => () => undefined;
const memory = (): KV => {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const instantJudge: Judge = (p) => ({ result: Promise.resolve({ kind: 'verdict', verdict: judgeHere(p) }), cancel: () => undefined });
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

let app: App | null = null;
function open(hash = '#/') {
  history.replaceState(null, '', hash);
  document.body.innerHTML = body;
  app = mountApp(document.getElementById('app')!, { clock: noClock, reducedMotion: () => true, now: () => NOW, store: memory(), judge: instantJudge });
  return app;
}
beforeEach(() => {
  document.title = '';
});
afterEach(() => {
  app?.stop();
  app = null;
});
const aboutText = () => document.querySelector('.about')!.textContent!.replace(/\s+/g, ' ');

describe('AC-53: the About page', () => {
  it('its route, heading and parts; fixed text', () => {
    expect(routeOf('#/about')).toEqual({ name: 'about' });
    open('#/about');
    expect(document.querySelector('main h2')!.textContent).toBe('About Will It Stop?');
    expect([...document.querySelectorAll('.about h3')].map((h) => h.textContent)).toEqual(['Who it is for', 'Five programs a day', 'Chips', 'How the referee decides', 'Signing in']);
    expect(document.querySelectorAll('.about button, .about input, .about [aria-live]')).toHaveLength(0);
  });

  it('who it is for: anyone, with no programming needed, and teachers, with the class uses of "For a class"', () => {
    open('#/about');
    const t = aboutText();
    expect(t).toContain('Anyone who likes a puzzle. You need no programming background to play.');
    expect(t).toContain('Teachers, too. A class needs no accounts, no setup and nothing installed');
    for (const use of [
      'the same five programs on the same day',
      '"Send this program to a friend" opens exactly one program',
      'In "Make your own", students build programs the referee can prove',
      // acceptance/m7.md, observation 1: each of the two pages for what it shows.
      '"Why?" shows why no program can always tell, and "The one nobody knows" runs a program nobody has proved always stops.',
    ])
      expect(t, use).toContain(use);
    expect(t).not.toContain('"The one nobody knows" show why');
  });

  it('five a day, from gentle to tricky, the same for everyone, a new set at 00:00 UTC, back only after 60 days (as the bank does it)', () => {
    open('#/about');
    expect(aboutText()).toContain('Each day brings five new programs, from gentle to tricky, the same for everyone. A new set starts at 00:00 UTC, and a program comes back only after 60 days.');
    const bank = loadBank();
    const ids = (d: number) => todaysFive(bank, d).map((p) => p.id);
    const last = new Map<number, number>();
    let gap = Infinity;
    for (let d = 1; d <= 240; d++)
      for (const id of ids(d)) {
        if (last.has(id)) gap = Math.min(gap, d - last.get(id)!);
        last.set(id, d);
      }
    expect(gap).toBe(60);
    expect(ids(61)).toEqual(ids(1));
  });

  it('chips: only for fun, 100 a day, playing the only way to get them, back to 100 the next day (as chips.ts does it)', () => {
    // R7.1-5: under 10 before a bet, the balance is raised to 10 (not 10 added): 5 chips become 10.
    const five = replay([{ stake: 50, correct: false }, { stake: 25, correct: false }, { stake: 10, correct: false }, { stake: 10, correct: false }]);
    expect(five.afterEach.at(-1)).toBe(5);
    expect(five.before.at(-1)).toBe(LOAN_TO);
    open('#/about');
    expect(aboutText()).not.toContain('lends');
    expect(aboutText()).toContain(`Chips are only for fun. Every day starts with ${START_CHIPS}, and you stake ${STAKES.join(', ').replace(/, (\d+)$/, ' or $1')} on each call. Playing is the only way to get chips: a right call wins its stake, and if you have fewer than ${LOAN_TO} before a bet, the house tops you up to ${LOAN_TO}. They start again at ${START_CHIPS} the next day.`);
  });

  it('how the referee decides, that it runs in the browser, and its honest limit, in the README\'s words', () => {
    open('#/about');
    const t = aboutText();
    for (const words of [
      'it stopped after so many turns; it came back to a position it had already been in, so it goes round for ever; or a fact stays true every turn and rules out the stop',
      'runs in your browser',
      'proves only what it can say in one of its few sentences',
      'cannot prove either answer, and those are never in the daily set',
    ]) {
      expect(t, words).toContain(words);
      expect(readme, words).toContain(words);
    }
  });

  it('signing in: the record across devices, every part plays without it, a teacher sees nothing of a student\'s; a link to Privacy', () => {
    open('#/about');
    const t = aboutText();
    expect(t).toContain('Every part of the game plays without signing in. Signing in keeps your record across devices. A teacher sees nothing of a student’s.');
    const link = document.querySelector<HTMLAnchorElement>('.about a[href="#/privacy"]')!;
    expect(link.textContent).toBe('The Privacy page');
    expect(link.parentElement!.textContent).toBe('The Privacy page says what is kept about you, where, for how long, and who sees it.');
  });

  it('every About sentence is in messages.ts; the introduction is the README\'s', () => {
    expect(readme).toContain('Read a program of a few lines, bet whether it ever stops, then see a reason you can check yourself for why you were right or wrong.');
    expect(ABOUT.parts[0][1][0].startsWith('Read a program of a few lines, bet whether it ever stops, then see a reason you can check yourself for why you were right or wrong.')).toBe(true);
    open('#/about');
    const written = [ABOUT.title, ...ABOUT.parts.flatMap(([h, ls]) => [h, ...ls]), ABOUT.privacy.join('')].filter(Boolean).join('');
    expect(document.querySelector('.about')!.textContent).toBe(written);
  });

  it('Today\'s line links to it, drawn as index.html paints it; the link opens it with the focus on its heading', async () => {
    open('#/');
    const line = document.querySelector('main .intro')!;
    expect(line.outerHTML).toBe(body.match(/<p class="intro">.*?<\/p>/)![0]);
    expect(line.textContent).toBe(`${MSG.intro} ${MSG.whatIsThis}`);
    // Nothing else is added to the screen: one line, and the menu keeps its seven links.
    expect(document.querySelectorAll('main .intro')).toHaveLength(1);
    expect([...document.querySelectorAll('header .menu a')].map((a) => a.textContent)).toEqual(['Today', 'More programs', 'Make your own', 'The one nobody knows', 'Why?', 'My record', 'Privacy']);
    (line.querySelector('a') as HTMLAnchorElement).focus();
    go(line.querySelector('a')!.getAttribute('href')!);
    await settle();
    expect(document.activeElement?.id).toBe('about-heading');
    // Nearest case: the line on "More programs" is the same line; on Why? there is none.
    go('#/more');
    expect(document.querySelector('main .intro a')?.getAttribute('href')).toBe('#/about');
    go('#/why');
    expect(document.querySelector('main .intro')).toBeNull();
  });
});

describe('AC-54: each screen\'s browser title', () => {
  it('the table: "<screen> · Will It Stop?" for each route', () => {
    expect(SCREEN_TITLES).toEqual({
      today: 'Today',
      more: 'More programs',
      p: 'A shared program',
      make: 'Make your own',
      c: 'A friend’s challenge',
      nobody: 'The one nobody knows',
      why: 'Why?',
      stats: 'My record',
      privacy: 'Privacy',
      about: 'About',
      admin: 'Admin',
    });
    expect(titleOf({ name: 'about' })).toBe('About · Will It Stop?');
  });

  it('opening each route sets its title, at load and at each change of route', async () => {
    const code = encodeProgram(F.F1);
    const routes: [string, string][] = [
      ['#/', 'Today'],
      ['#/more', 'More programs'],
      ['#/p/150', 'A shared program'],
      ['#/make', 'Make your own'],
      [`#/c/${code}`, 'A friend’s challenge'],
      ['#/nobody', 'The one nobody knows'],
      ['#/why', 'Why?'],
      ['#/stats', 'My record'],
      ['#/privacy', 'Privacy'],
      ['#/about', 'About'],
      ['#/admin', 'Admin'],
    ];
    open('#/about');
    expect(document.title).toBe('About · Will It Stop?');
    for (const [hash, name] of routes) {
      go(hash);
      await settle();
      expect(document.title, hash).toBe(`${name} · Will It Stop?`);
    }
    // Other forms: an unknown route opens Today; a link to one of today's five opens Today.
    go('#/nowhere');
    expect(document.title).toBe('Today · Will It Stop?');
    go(`#/p/${todaysFive(loadBank(), 1)[0].id}`);
    expect(document.title).toBe('Today · Will It Stop?');
  });

  it('a challenge\'s title holds neither its program nor its code nor its answer, before and after the bet', async () => {
    const code = encodeProgram(F.F9);
    open(`#/c/${code}`);
    await settle();
    const before = document.title;
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'It stops')!.click();
    await settle();
    for (const t of [before, document.title]) {
      expect(t).toBe('A friend’s challenge · Will It Stop?');
      expect(t).not.toContain(code);
      for (const s of programSentences(F.F9)) expect(t).not.toContain(s);
      expect(t).not.toMatch(/stops\b|never|right|wrong|circle/i);
    }
  });
});

describe('AC-54: the link preview in index.html', () => {
  const meta = (attr: 'property' | 'name', key: string) => new RegExp(`<meta ${attr}="${key.replace(/:/g, ':')}" content="([^"]*)" />`).exec(html)?.[1];

  it('the og: and twitter: tags, with the image at its absolute hintwise.org address', () => {
    expect(meta('property', 'og:type')).toBe('website');
    expect(meta('property', 'og:url')).toBe('https://will-it-stop.hintwise.org/');
    expect(meta('property', 'og:title')).toBe('Will It Stop?');
    expect(meta('property', 'og:image')).toBe('https://will-it-stop.hintwise.org/social.png');
    expect(meta('property', 'og:image:width')).toBe('1200');
    expect(meta('property', 'og:image:height')).toBe('630');
    expect(meta('property', 'og:image:alt')!.length).toBeGreaterThan(40);
    expect(meta('name', 'twitter:card')).toBe('summary_large_image');
    expect(meta('name', 'twitter:title')).toBe('Will It Stop?');
    expect(meta('name', 'twitter:image')).toBe('https://will-it-stop.hintwise.org/social.png');
    const description = /<meta name="description" content="([^"]*)" \/>/.exec(html)![1];
    expect(meta('property', 'og:description')).toBe(description);
    expect(meta('name', 'twitter:description')).toBe(description);
  });

  it('no tag names a program, a challenge or an answer', () => {
    const tags = [...html.matchAll(/<meta (?:property|name)="(?:og|twitter):[^"]+" content="([^"]*)" \/>/g)].map((m) => m[1]);
    expect(tags.length).toBe(13);
    for (const t of tags) {
      expect(t).not.toMatch(/Start: |Stop when|Otherwise:|#\/c\/|#\/p\/|stops after|goes round|proves it/);
    }
  });

  it('the image: a PNG in public/, 1200 x 630', () => {
    const png = readFileSync('public/social.png');
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    // The picture's source holds the game's name and a program card, with no answer.
    const source = readFileSync('scripts/social.html', 'utf8');
    expect(source).toContain('Will it stop?');
    expect(source).toContain('<li>Stop when red is even.</li>');
    expect(source).not.toMatch(/proves|You were|goes round/);
    // R7.1-6: both side buttons drawn alike, as the app draws them; neither is marked.
    expect(source).not.toMatch(/span:(first|last|nth)-child|span\.(chosen|picked)/);
    expect(source).toContain('<div class="sides"><span>It stops</span><span>It never stops</span></div>');
  });
});
