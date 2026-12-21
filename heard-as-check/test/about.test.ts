// @vitest-environment jsdom
/**
 * The introduction on the home screen and the About page at #about (owner,
 * 20 Dec 2026: "All 16 apps should have a detailed about page and a shorter
 * introduction on the main page").
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { ABOUT, ABOUT_HREF, DAILY_CHECKS, INTRO, SOURCE_URL, WORKER_SOURCE_URL } from '../src/about';
import { isAboutHash, renderAbout, renderIntro } from '../src/aboutPage';
import { APP_NAME } from '../src/core/text';
import { VERDICTS } from '../src/core/verdict';
import { SAMPLES } from '../src/samples';
import { mount } from '../src/ui/app';

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};
const shellHtml = /<div id="app">[\s\S]*?<\/main><\/div>/.exec(fs.readFileSync('index.html', 'utf8'))![0];
// AC-5's guard (test/site.test.ts), here for the words this file adds.
const MONEY = /\b(prices?|pricing|plans?|payments?|pay|upgrade|premium|subscribe|subscriptions?|billing|checkout|trial)\b|[$€£]\s?\d/i;
const shownH1s = () => [...document.querySelectorAll('h1')].filter((h) => !h.closest('main.on-about > :not(.about)')).map(text);

describe('the introduction', () => {
  const intro = renderIntro(document, INTRO);

  it('says who it is for, what it does, what a visitor can do and what needs sign-in', () => {
    const t = text(intro);
    expect(t).toContain('makers of tools that produce tagged PDFs');
    expect(t).toContain('PDF-remediation teams');
    expect(t).toContain('what a listener is actually handed');
    expect(t).toContain('Without signing in, open one of the three recorded examples');
    expect(t).toContain(`up to 10 MB, ${DAILY_CHECKS} checks a day, free`);
    expect(t).toContain('sign in with Google or an email code');
    expect(SAMPLES).toHaveLength(3);
    const sentences = INTRO.paragraphs.join(' ').split(/(?<!\d)[.!?](?:\s|$)/).filter((s) => s.trim());
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(5);
  });

  it('ends with the About link', () => {
    const last = intro.lastElementChild!.querySelector('a')!;
    expect(last.textContent).toBe(`About ${APP_NAME}`);
    expect(last.getAttribute('href')).toBe(ABOUT_HREF);
    expect(isAboutHash(ABOUT_HREF)).toBe(true);
  });
});

describe('the About page', () => {
  const about = renderAbout(document, ABOUT);

  it('has one h1, then its sections as h2 in order, with no level skipped', () => {
    expect([...about.querySelectorAll('h1')].map(text)).toEqual([`About ${APP_NAME}`]);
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

  it('names every example and verdict, the limit and the simulation, and links both source folders', () => {
    const t = text(about);
    for (const s of SAMPLES) expect(t).toContain(s.title);
    for (const v of VERDICTS) expect(t).toContain(`"${v}"`);
    expect(t).toContain('This is a simulation, not a real screen reader');
    expect(t).toContain('Simulated from pdf.js in Chromium; evaluation, not certification.');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining([SOURCE_URL, WORKER_SOURCE_URL]));
  });

  it('has no price or payment wording and claims no conformance (AC-5, AC-33)', () => {
    const t = text(about) + text(renderIntro(document, INTRO));
    expect(t).not.toMatch(MONEY);
    expect(t).not.toMatch(/\b(compliant|conformant|certified)\b/i);
  });
});

describe('the page at #about', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    history.replaceState(null, '', '/');
  });

  it('opens directly at #about with its own title and one h1, and keeps the home screen for the way back', async () => {
    document.title = APP_NAME;
    history.replaceState(null, '', '/#about');
    document.body.innerHTML = shellHtml;
    const root = document.getElementById('app') as HTMLElement;
    const end = mount(root, { client: null });
    expect(document.title).toBe(ABOUT.title);
    const main = root.querySelector('main')!;
    expect(main.classList.contains('on-about')).toBe(true);
    expect(main.querySelector(':scope > .about h1')!.textContent).toBe(`About ${APP_NAME}`);
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.querySelector('header > p.site-title a')!.getAttribute('href')).toBe('#');
    expect(root.querySelector('footer.app-foot a')!.getAttribute('aria-current')).toBe('page');

    // The way back: the home screen as it was, the name the h1 again.
    const examples = root.querySelector('[data-sample="no-alt"]');
    location.hash = '';
    await until(() => document.title === APP_NAME);
    expect(main.classList.contains('on-about')).toBe(false);
    expect(root.querySelector('.about')).toBeNull();
    expect(root.querySelector('header > h1')!.textContent).toBe(APP_NAME);
    expect(root.querySelector('[data-sample="no-alt"]')).toBe(examples);
    expect(root.querySelector('footer.app-foot a')!.hasAttribute('aria-current')).toBe(false);
    expect(shownH1s()).toEqual([APP_NAME]);

    // A link to #about moves the focus to the page's heading.
    location.hash = '#about';
    await until(() => document.title === ABOUT.title);
    expect(document.activeElement).toBe(root.querySelector('#about-heading'));
    end();
  });

  it('the home screen has the introduction before the check area and the About link in its footer', () => {
    document.body.innerHTML = shellHtml;
    const root = document.getElementById('app') as HTMLElement;
    mount(root, { client: null });
    const intro = root.querySelector('main > .intro')!;
    expect(intro.nextElementSibling!.id).toBe('check-area');
    expect(intro.querySelector('a')!.getAttribute('href')).toBe('#about');
    expect(root.querySelector('footer.app-foot a')!.getAttribute('href')).toBe('#about');
    expect(root.lastElementChild!.tagName).toBe('FOOTER');
  });

  it("the worked example's words are the recorded example's result", async () => {
    document.body.innerHTML = shellHtml;
    const root = document.getElementById('app') as HTMLElement;
    mount(root, { client: null });
    (root.querySelector('[data-sample="no-alt"]') as HTMLButtonElement).click();
    await until(() => root.querySelector('.result.example .verdict') !== null);
    const result = text(root.querySelector('#result-area')!);
    expect(text(root.querySelector('.verdict')!)).toBe('Verdict: Fails the validator and the reading');
    expect(result).toContain('1 error');
    expect(result).toContain('figure, no description');
    expect(result).toContain('Figure with no description (error), page 1');
    const example = text(renderAbout(document, ABOUT));
    for (const words of ['"Fails the validator and the reading", with 1 error', '"figure, no description"', '"Figure with no description (error), page 1"']) expect(example).toContain(words);
  });
});
