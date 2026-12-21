// @vitest-environment jsdom
// The introduction on the main page (src/intro.ts) and the About page (about.html).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ABOUT_HREF, ABOUT_LABEL, INTRO_SENTENCES, introBlock } from '../src/intro';

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');

describe('the introduction on the main page', () => {
  it('says what it is, who it is for, what is inside, how to start and that no sign-in is needed', () => {
    const text = introBlock().textContent ?? '';
    expect(INTRO_SENTENCES.length).toBeGreaterThanOrEqual(2);
    expect(INTRO_SENTENCES.length).toBeLessThanOrEqual(5);
    expect(text).toContain('operating-systems students and instructors');
    expect(text).toContain('6 ready-made policies');
    expect(text).toContain('6 scenarios');
    expect(text).toContain('press Run');
    expect(text).toContain('No sign-in');
  });

  it('ends with a link to the About page', () => {
    const links = introBlock().querySelectorAll('a');
    const last = links[links.length - 1];
    expect(last.textContent).toBe('About Elevator Algorithm Lab');
    expect(last.getAttribute('href')).toBe('about.html');
  });

  it('is drawn in the header, and the footer links to the About page too', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const header = main.slice(main.indexOf("'header',"), main.indexOf("'main',"));
    expect(header).toContain('introBlock()');
    const footer = main.slice(main.indexOf("'footer',"));
    expect(footer).toContain('ABOUT_HREF');
    expect(ABOUT_LABEL).toBe('About Elevator Algorithm Lab');
  });
});

describe('the About page', () => {
  it('has its own title and one h1', () => {
    expect(about.title).toBe('About Elevator Algorithm Lab');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
  });

  it('has the sections a new visitor needs, in heading order', () => {
    const h2 = [...about.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual(["What it is", 'Who it is for', "What's inside", 'How to use it', 'Sign-in and what is stored', 'Limits', 'Where it came from']);
    const levels = [...about.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });

  it('names every policy and scenario the app ships', async () => {
    const { POLICIES } = await import('../src/core/policies');
    const { SCENARIOS } = await import('../src/core/scenarios');
    const text = about.body.textContent ?? '';
    for (const p of POLICIES) expect(text).toContain(p.name);
    for (const s of SCENARIOS) expect(text).toContain(s.name);
    expect(POLICIES).toHaveLength(6);
    expect(SCENARIOS).toHaveLength(6);
  });

  it('has landmarks, links back to the lab and to the source folder', () => {
    expect(about.querySelector('header')).not.toBeNull();
    expect(about.querySelector('main')).not.toBeNull();
    expect(about.querySelector('footer a')?.getAttribute('href')).toBe('./');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://github.com/pisanuw/claude-built-apps/tree/main/elevator-algorithm-lab');
  });

  it('is built as its own page, so /about.html loads directly', () => {
    expect(ABOUT_HREF).toBe('about.html');
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/about:\s*'about\.html'/);
    expect(aboutHtml).toContain('<script type="module" src="/src/about.ts"></script>');
  });
});
