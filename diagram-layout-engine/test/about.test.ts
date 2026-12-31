// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ABOUT, ABOUT_HREF, APP_NAME, BENCH_GRAPHS, EXAMPLE_EDGE, INTRO, SOURCE_URL, TAGLINE } from '../src/about';
import { isAboutHash, renderAbout, renderIntro } from '../src/aboutPage';
import { benchmarkGraphs } from '../src/core/bench';
import { DIFF_EXAMPLES, EXAMPLES } from '../src/core/examples';
import { layoutChart } from '../src/core/layout';
import { parse } from '../src/core/parser';
import { THEMES } from '../src/core/themes';
import { start } from '../src/ui/app';

const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ') ?? '';
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};

describe('the introduction', () => {
  const intro = renderIntro(document, INTRO);

  it('says what it is, who it is for, what is inside, how to start and that there is no sign-in', () => {
    const t = text(intro);
    expect(t).toContain('Type or paste a Mermaid flowchart');
    expect(t).toContain('students building their own layout engine as a class project');
    expect(t).toContain(`${EXAMPLES.length} example diagrams`);
    expect(t).toContain(`Benchmark of ${BENCH_GRAPHS} graphs`);
    expect(t).toContain('Pick an example in the Editor to start');
    expect(t).toContain('No sign-in');
    const sentences = INTRO.paragraphs.join(' ').split(/(?<!\d)[.!?](?:\s|$)/).filter((s) => s.trim());
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(5);
    expect(TAGLINE).not.toMatch(/Sugiyama/);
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

  it('names every example and theme, with the counts the core has, and links the source folder', () => {
    const t = text(about);
    for (const e of EXAMPLES) expect(t).toContain(e.title);
    for (const th of THEMES) expect(t).toContain(th.label);
    expect(t).toContain(`one of the ${DIFF_EXAMPLES.length} bundled pairs`);
    expect(benchmarkGraphs()).toHaveLength(BENCH_GRAPHS);
    expect([...about.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(SOURCE_URL);
    expect(about.querySelector('.about-back a')!.getAttribute('href')).toBe('#editor');
  });

  it("the worked example's claims are the engine's", () => {
    const ci = EXAMPLES.find((e) => e.title === 'CI/CD pipeline')!;
    const before = layoutChart(parse(ci.source));
    const after = layoutChart(parse(`${ci.source}${EXAMPLE_EDGE}\n`));
    expect(after.stats.edges).toBe(before.stats.edges + 1);
    expect(after.stats.dummies).toBeGreaterThan(before.stats.dummies);
    expect(after.stats.layers).toBe(before.stats.layers);
    expect(THEMES.find((th) => th.id === 'blueprint')!.dark).toBe(true);
    // Mermaid in the page is code, so the arrow is never drawn as a ligature.
    expect([...about.querySelectorAll('code')].map(text)).toEqual(['A --> B', 'flowchart TD', EXAMPLE_EDGE]);
  });
});

describe('the app shell', () => {
  let root: HTMLElement;
  beforeAll(async () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
    HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
    localStorage.clear();
    document.title = APP_NAME;
    history.replaceState(null, '', '/#about');
    document.body.innerHTML = '<div id="app"></div>';
    root = document.getElementById('app') as HTMLElement;
    await start(root);
  });

  it('opens the About page at #about, with its own title and one h1, and goes back on a tab', async () => {
    const shownH1s = () => [...root.querySelectorAll('h1')].filter((h) => !h.closest('[hidden]')).map(text);
    expect(document.title).toBe(ABOUT.title);
    expect(shownH1s()).toEqual([`About ${APP_NAME}`]);
    expect(root.querySelector('.site-title a')!.getAttribute('href')).toBe('#editor');
    expect(root.querySelector('.about-link')!.getAttribute('aria-current')).toBe('page');
    expect((root.querySelector('#intro') as HTMLElement).hidden).toBe(true);
    expect([...root.querySelectorAll<HTMLElement>('.panel')].filter((p) => !p.hidden).map((p) => p.id)).toEqual(['panel-about']);

    root.querySelector<HTMLButtonElement>('#tab-guide')!.click();
    expect(document.title).toBe(APP_NAME);
    expect(location.hash).toBe('');
    expect(shownH1s()).toEqual([APP_NAME]);
    expect((root.querySelector('#intro') as HTMLElement).hidden).toBe(false);
    // The Guide points at the About page instead of repeating it.
    expect(root.querySelector('#panel-guide a[href="#about"]')).not.toBeNull();

    location.hash = '#about';
    await until(() => document.title === ABOUT.title);
    expect(document.activeElement).toBe(root.querySelector('#about-heading'));
    location.hash = '#editor';
    await until(() => document.title === APP_NAME);
    expect(root.querySelector('#tab-editor')!.getAttribute('aria-selected')).toBe('true');
  });

  it('shows the tagline, the introduction first in main, and About links in the header and the footer', () => {
    expect(root.querySelector('header .tagline')!.textContent).toBe(TAGLINE);
    expect(root.querySelector('main')!.firstElementChild!.id).toBe('intro');
    expect(root.querySelector('header .about-link')!.getAttribute('href')).toBe('#about');
    expect(root.querySelector('footer.foot a[href="#about"]')).not.toBeNull();
  });
});
