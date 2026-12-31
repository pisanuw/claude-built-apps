// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { ABOUT, ABOUT_HREF, INTRO, LONG_NAME, SOURCE_URL } from '../src/about';
import { isAboutHash, renderAbout, renderIntro } from '../src/aboutPage';
import { BENCH } from '../src/core/bench';
import { EXERCISES } from '../src/core/exercises';
import { HISTORICAL_TABLE, elapsedBetween, parseLabel, validateLabel } from '../src/core/leaps';
import { mountApp } from '../src/ui/app';

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};

describe('the introduction', () => {
  const intro = renderIntro(document, INTRO);

  it('says what it is, who it is for, what is inside, how to start and that there is no sign-in', () => {
    const t = text(intro);
    expect(t).toContain('systems and databases courses');
    expect(t).toContain('inserted 27 times since 1972');
    expect(t).toContain('Four tabs');
    expect(t).toContain('four fix-the-bug exercises');
    expect(t).toContain('JS Date, Temporal, Python and Postgres');
    expect(t).toContain('Start on the Timeline tab');
    expect(t).toContain('No sign-in');
    const sentences = INTRO.paragraphs.join(' ').split(/(?<!\d)[.!?](?:\s|$)/).filter((s) => s.trim());
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(5);
  });

  it('ends with the About link', () => {
    const last = intro.lastElementChild!.querySelector('a')!;
    expect(last.textContent).toBe(`About ${LONG_NAME}`);
    expect(last.getAttribute('href')).toBe(ABOUT_HREF);
    expect(isAboutHash(ABOUT_HREF)).toBe(true);
  });
});

describe('the About page', () => {
  const about = renderAbout(document, ABOUT);

  it('has one h1, then its sections as h2 in order, with no level skipped', () => {
    expect([...about.querySelectorAll('h1')].map(text)).toEqual([`About ${LONG_NAME}`]);
    expect([...about.querySelectorAll('h2')].map(text)).toEqual([
      'What it is',
      'Who it is for',
      "What's inside",
      'How to use it',
      'Sign-in and what is stored',
      'Limits',
      'Where it came from',
    ]);
    let last = 1;
    for (const h of about.querySelectorAll('h1, h2, h3')) {
      const level = Number(h.tagName[1]);
      expect(level - last).toBeLessThanOrEqual(1);
      last = level;
    }
  });

  it('names every bench case and exercise, with the counts, and links the source folder', () => {
    const t = text(about);
    expect(BENCH.cases).toHaveLength(10);
    expect(t).toContain('10 cases in four runtimes');
    for (const c of BENCH.cases) expect(t).toContain(c.title);
    expect(EXERCISES).toHaveLength(4);
    for (const e of EXERCISES) expect(t).toContain(e.title);
    expect(t).toContain(`recorded on ${BENCH.recordedOn}`);
    expect([...about.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(SOURCE_URL);
    expect(about.querySelector('.about-back a')!.getAttribute('href')).toBe('#timeline');
  });

  it("the worked example's claims are the core's", () => {
    // 2017-06-30T23:59:60 never happened; the converter's check rejects it.
    expect(validateLabel(parseLabel('2017-06-30T23:59:60'), HISTORICAL_TABLE)).not.toBeNull();
    expect(validateLabel(parseLabel('2016-12-31T23:59:60.5'), HISTORICAL_TABLE)).toBeNull();
    // The last second of 2016 lasted 2 s; every recorded runtime says 1.
    expect(elapsedBetween('2016-12-31T23:59:59', '2017-01-01T00:00:00')).toBe(2);
    const c = BENCH.cases.find((x) => x.title === 'Seconds from 23:59:59 to midnight')!;
    for (const r of Object.values(c.results)) expect(Number(r!.output)).toBe(1);
    expect(text(about)).toContain('every runtime answering 1 second at the end of 2016, when it was 2');
  });
});

describe('the app shell', () => {
  afterEach(() => {
    document.body.replaceChildren();
    history.replaceState(null, '', '#');
  });

  it('opens the About page at #about, with its own title and one h1, and goes back on a tab', async () => {
    document.title = '23:59:60';
    history.replaceState(null, '', '#about');
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    expect(document.title).toBe(ABOUT.title);
    expect([...document.querySelectorAll('h1')].map(text)).toEqual([`About ${LONG_NAME}`]);
    expect(document.querySelector('.site-title a')!.getAttribute('href')).toBe('#timeline');
    expect(document.querySelector('.about-link')!.getAttribute('aria-current')).toBe('page');
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(true);

    location.hash = '#bench';
    await until(() => document.title === '23:59:60');
    expect([...document.querySelectorAll('h1')].map(text)).toEqual(['23:59:60A lab for the second that breaks software']);
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('#tab-bench')!.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('header .about-link')!.getAttribute('href')).toBe('#about');

    location.hash = '#about';
    await until(() => document.title === ABOUT.title);
    expect(document.activeElement).toBe(document.querySelector('#about-heading'));
  });
});
