// @vitest-environment jsdom
// The introduction on the main page (src/intro.ts), the About page (about.html), and the scroll fix that keeps a
// phone visitor on the title (src/core/scroll.ts).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { examples } from '../src/core/examples';
import { nearestScroll } from '../src/core/scroll';
import { ABOUT_HREF, ABOUT_LABEL, INTRO_SENTENCES, introHtml } from '../src/intro';

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const appSource = readFileSync('src/ui/app.ts', 'utf8');
const intro = new DOMParser().parseFromString(introHtml(), 'text/html').body;

describe('the introduction on the main page', () => {
  it('says what it is, who it is for, what is inside, how to start and that no sign-in is needed', () => {
    const text = intro.textContent ?? '';
    expect(INTRO_SENTENCES.length).toBeGreaterThanOrEqual(2);
    expect(INTRO_SENTENCES.length).toBeLessThanOrEqual(5);
    expect(text).toContain('For developers and students learning TypeScript');
    expect(text).toContain(`${examples.length} examples`);
    expect(examples).toHaveLength(8);
    expect(text).toContain('press Play');
    // A share link or a return visit opens other code (src/ui/app.ts: shared link, then last session, then the first example).
    expect(text).toContain('on a first visit the first one is already loaded');
    expect(text).toContain('No sign-in');
  });

  it('ends with a link to the About page', () => {
    const links = intro.querySelectorAll('a');
    const last = links[links.length - 1];
    expect(last.textContent).toBe('About Type Witness');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(ABOUT_LABEL).toBe('About Type Witness');
  });

  it('is in the header after the tagline, and the footer links to the About page too', () => {
    const header = appSource.slice(appSource.indexOf('<header class="top">'), appSource.indexOf('</header>'));
    expect(header.indexOf('tagline')).toBeLessThan(header.indexOf('${introHtml()}'));
    const footer = appSource.slice(appSource.indexOf('<footer class="foot">'), appSource.indexOf('</footer>'));
    expect(footer).toContain('${ABOUT_HREF}');
  });
});

describe('the page stays on its title on a phone', () => {
  it('never calls scrollIntoView, which also scrolls the page', () => {
    expect(appSource).not.toContain('scrollIntoView');
    expect(appSource).toContain('revealIn(witness, mark)');
    expect(appSource).toContain('revealIn(stepsScroll, active)');
  });

  it('leaves the box alone when the item is already in view', () => {
    expect(nearestScroll(0, 100, 10, 20)).toBe(0);
    expect(nearestScroll(50, 100, 50, 100)).toBe(50);
  });

  it('scrolls down just enough for an item below the view', () => {
    expect(nearestScroll(0, 100, 150, 20)).toBe(70);
  });

  it('scrolls up to an item above the view', () => {
    expect(nearestScroll(200, 100, 120, 20)).toBe(120);
  });

  it('aligns an item larger than the box to its start', () => {
    expect(nearestScroll(0, 100, 150, 300)).toBe(150);
    expect(nearestScroll(0, 100, -5, 300)).toBe(0);
  });
});

describe('the About page', () => {
  it('has its own title and one h1', () => {
    expect(about.title).toBe('About Type Witness');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
  });

  it('has the sections a new visitor needs, in heading order', () => {
    const h2 = [...about.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual(['What it is', 'Who it is for', "What's inside", 'How to use it', 'Sign-in and what is stored', 'Limits', 'Where it came from']);
    const levels = [...about.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });

  it('names every example the app ships, and quotes the worked example as it is', () => {
    const text = about.body.textContent ?? '';
    for (const e of examples) expect(text).toContain(e.title);
    const worked = examples.find((e) => e.id === 'typeof-narrowing')!;
    expect(about.querySelector('pre code')?.textContent).toBe(worked.code.trimEnd());
  });

  it('has landmarks, links back to the app and to the source folder', () => {
    expect(about.querySelector('header')).not.toBeNull();
    expect(about.querySelector('main')).not.toBeNull();
    expect(about.querySelector('footer a')?.getAttribute('href')).toBe('./');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://github.com/pisanuw/claude-built-apps/tree/main/type-witness');
  });

  it('is built as its own page, so /about.html loads directly', () => {
    expect(ABOUT_HREF).toBe('about.html');
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/about:\s*'about\.html'/);
    expect(aboutHtml).toContain('<script type="module" src="/src/about.ts"></script>');
  });
});
