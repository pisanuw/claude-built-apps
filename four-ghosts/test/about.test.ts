// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { ABOUT, ABOUT_HREF, APP_NAME, INTRO, SOURCE_URL } from '../src/about';
import { isAboutHash, renderAbout, renderIntro } from '../src/aboutPage';
import { GHOST_IDS, GHOST_META } from '../src/core/ghosts';
import { FREE_PLAY_ID, SCENARIOS } from '../src/core/scenarios';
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
    expect(t).toContain('game-AI and introductory AI courses');
    expect(t).toContain('four ghosts of the 1980 arcade maze game');
    expect(t).toContain('two mazes, six lesson scenarios');
    expect(t).toContain('press "Next decision"');
    expect(t).toContain('No sign-in');
    // Two to five sentences, before the link.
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

  it('has one h1, then its sections as h2 in order', () => {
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
    // No heading skips a level.
    let last = 1;
    for (const h of about.querySelectorAll('h1, h2, h3')) {
      const level = Number(h.tagName[1]);
      expect(level - last).toBeLessThanOrEqual(1);
      last = level;
    }
  });

  it('names every ghost, every lesson scenario and the source folder', () => {
    const t = text(about);
    for (const id of GHOST_IDS) expect(t).toContain(GHOST_META[id].name);
    const lessons = SCENARIOS.filter((s) => s.id !== FREE_PLAY_ID);
    expect(lessons).toHaveLength(6);
    for (const s of lessons) expect(t).toContain(s.title.replace(/^\d+\.\s*/, ''));
    expect(t).toContain('two of them tie at 41');
    expect([...about.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(SOURCE_URL);
    expect(about.querySelector('.about-back a')!.getAttribute('href')).toBe('#maze');
    // The table of ghosts scrolls in its own named region.
    expect(about.querySelector('.about-table')!.getAttribute('aria-label')).toBeTruthy();
  });

  it('names no trademarked game', () => {
    expect(text(about) + text(renderIntro(document, INTRO))).not.toMatch(/pac|namco|blinky|pinky|inky|clyde/i);
  });

  it('answers #about and #/about, and nothing else', () => {
    expect(isAboutHash('#about')).toBe(true);
    expect(isAboutHash('#/about')).toBe(true);
    for (const h of ['', '#', '#maze', '#rules', '#aboutx']) expect(isAboutHash(h)).toBe(false);
  });
});

describe('the app shell', () => {
  afterEach(() => {
    document.body.replaceChildren();
    history.replaceState(null, '', '#');
  });

  it('opens the About page at #about, with its own title and one h1, and goes back on a tab', async () => {
    document.title = APP_NAME;
    history.replaceState(null, '', '#about');
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    expect(document.title).toBe(ABOUT.title);
    expect([...document.querySelectorAll('h1')].map(text)).toEqual([`About ${APP_NAME}`]);
    expect(document.querySelector('.site-title a')!.getAttribute('href')).toBe('#maze');
    expect(document.querySelector('.about-link')!.getAttribute('aria-current')).toBe('page');
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(true);

    location.hash = '#rules';
    await until(() => document.title === APP_NAME);
    expect([...document.querySelectorAll('h1')].map(text)).toEqual([`${APP_NAME}How four one-line rules make a chase`]);
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(false);
    expect(document.querySelector('.about-link')!.hasAttribute('aria-current')).toBe(false);
    expect(document.querySelector('#tab-rules')!.getAttribute('aria-selected')).toBe('true');

    location.hash = '#about';
    await until(() => document.title === ABOUT.title);
    // Opened from a link, the page's heading takes the focus.
    expect(document.activeElement).toBe(document.querySelector('#about-heading'));
  });

  it('shows the introduction and the About link in the header of a tool tab', () => {
    history.replaceState(null, '', '#rules');
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    const header = document.querySelector('header')!;
    expect(header.querySelector('.intro')).not.toBeNull();
    expect(header.querySelector('.about-link')!.getAttribute('href')).toBe('#about');
    expect(text(header.querySelector('.intro')!)).toContain(`About ${APP_NAME}`);
  });
});
