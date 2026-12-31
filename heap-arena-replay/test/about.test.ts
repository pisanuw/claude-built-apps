// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { ABOUT, ABOUT_HREF, APP_NAME, INTRO, SOURCE_URL, TAGLINE } from '../src/about';
import { isAboutHash, renderAbout, renderIntro } from '../src/aboutPage';
import { DEFAULT_CONFIG } from '../src/core/heap';
import { QUESTION_TYPES } from '../src/core/quiz';
import { PRESETS, parseTrace, runTrace } from '../src/core/trace';
import { mountApp } from '../src/ui/app';

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';
// The h1s a reader meets: a hidden tab panel's are not on the page.
const shownH1s = () => [...document.querySelectorAll('h1')].filter((h) => !h.closest('[hidden]')).map(text);
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};

describe('the introduction', () => {
  const intro = renderIntro(document, INTRO);

  it('says what it is, who it is for, what is inside, how to start and that there is no sign-in', () => {
    const t = text(intro);
    expect(t).toContain('shows how a memory allocator works');
    expect(t).toContain('students and instructors in systems courses');
    expect(t).toContain(`${PRESETS.length} ready-made traces, 4 placement policies on 3 kinds of free list`);
    expect(t).toContain(`Quiz tab with ${QUESTION_TYPES.length} kinds of question`);
    expect(t).toContain('press Play');
    expect(t).toContain('No sign-in');
    const sentences = INTRO.paragraphs.join(' ').split(/(?<!\d)[.!?](?:\s|$)/).filter((s) => s.trim());
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(5);
    // The tagline says it in plain words.
    expect(TAGLINE).not.toMatch(/word-accurate/);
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
      'How it works',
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

  it('names every preset, keeps the old About tab\'s notes, and links the source folder', () => {
    const t = text(about);
    for (const p of PRESETS) expect(t).toContain(p.title);
    for (const h of ['What the strip shows', 'Block sizes', 'Policies', 'Realloc', 'Trace format', 'Keys']) expect([...about.querySelectorAll('h3')].map(text)).toContain(h);
    const pre = about.querySelector('pre.ctx')!;
    expect(pre.getAttribute('role')).toBe('region');
    expect(pre.getAttribute('aria-label')).toBe('Trace format');
    expect(pre.getAttribute('tabindex')).toBe('0');
    expect([...about.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(SOURCE_URL);
  });

  it("the worked example's claims are the simulator's", () => {
    const t = parseTrace(PRESETS[0].text);
    expect(PRESETS[0].heapSize).toBe(256);
    expect(t.ops).toHaveLength(12);
    const run = runTrace(t.ops, { ...DEFAULT_CONFIG, heapSize: 256 });
    // malloc(60) at the seventh step fits; malloc(120) at the ninth fails; the twelfth fits.
    const e = (n: number) => run.steps[n - 1].event as { kind: string; result: number | null };
    expect(e(7)).toMatchObject({ kind: 'malloc' });
    expect(e(7).result).not.toBeNull();
    expect(e(9).result).toBeNull();
    expect(e(12).result).not.toBeNull();
    expect(run.summary.failures).toBe(1);
  });
});

describe('the app shell', () => {
  afterEach(() => {
    document.body.replaceChildren();
    history.replaceState(null, '', '/');
  });

  it('opens the About page at #about, full width, with its own title and one h1, and leaves it for the replay', async () => {
    document.title = APP_NAME;
    history.replaceState(null, '', '/#about');
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    expect(document.title).toBe(ABOUT.title);
    expect(shownH1s()).toEqual([`About ${APP_NAME}`]);
    expect(document.querySelector('.layout')!.classList.contains('about-mode')).toBe(true);
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(true);
    expect(document.querySelector('button[data-tab="about"]')!.classList.contains('active')).toBe(true);

    location.hash = '#replay';
    await until(() => document.title === APP_NAME);
    expect(shownH1s()).toEqual([APP_NAME]);
    expect(document.querySelector('.layout')!.classList.contains('about-mode')).toBe(false);
    expect((document.querySelector('.intro') as HTMLElement).hidden).toBe(false);

    location.hash = '#about';
    await until(() => document.title === ABOUT.title);
    await until(() => document.activeElement === document.querySelector('#about-heading'));
  });

  it('shows the introduction before the tool, and the About tab moves the address to #about and back', () => {
    document.title = APP_NAME;
    const root = document.createElement('div');
    document.body.append(root);
    mountApp(root);
    expect([...root.children].map((c) => c.className || c.tagName)).toEqual(['top', 'intro', 'layout']);
    expect(root.querySelector('.tag')!.textContent).toBe(TAGLINE);
    root.querySelector<HTMLButtonElement>('button[data-tab="about"]')!.click();
    expect(location.hash).toBe('#about');
    expect(document.title).toBe(ABOUT.title);
    root.querySelector<HTMLButtonElement>('button[data-tab="quiz"]')!.click();
    expect(location.hash).toBe('');
    expect(document.title).toBe(APP_NAME);
  });
});
