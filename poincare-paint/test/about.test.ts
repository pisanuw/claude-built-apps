// @vitest-environment jsdom
// The introduction on the main page (src/intro.ts) and the About page (about.html).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ABOUT_HREF, ABOUT_LABEL, INTRO_SENTENCES, introBlock } from '../src/intro';

const aboutHtml = readFileSync('about.html', 'utf8');
const about = new DOMParser().parseFromString(aboutHtml, 'text/html');
const appSource = readFileSync('src/ui/app.ts', 'utf8');

describe('the introduction on the main page', () => {
  it('says what it is, who it is for, what is inside, how to start and that no sign-in is needed', () => {
    const text = introBlock().textContent ?? '';
    expect(INTRO_SENTENCES.length).toBeGreaterThanOrEqual(2);
    expect(INTRO_SENTENCES.length).toBeLessThanOrEqual(5);
    expect(text).toContain('Circle Limit');
    expect(text).toContain('classroom demo');
    expect(text).toContain('10 preset tilings');
    expect(text).toContain('To start, draw in the disk');
    expect(text).toContain('No sign-in');
  });

  it('ends with a link to the About page', () => {
    const links = introBlock().querySelectorAll('a');
    const last = links[links.length - 1];
    expect(last.textContent).toBe('About Poincaré Paint');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(ABOUT_LABEL).toBe('About Poincaré Paint');
  });

  it('is drawn in the header, after the tagline', () => {
    const header = appSource.slice(appSource.indexOf("h('header'"), appSource.indexOf("h('main'"));
    expect(header).toContain('introBlock()');
    expect(header.indexOf('tagline')).toBeLessThan(header.indexOf('introBlock()'));
  });

  it('counts the presets the app really offers', () => {
    const presets = appSource.slice(appSource.indexOf('const PRESETS'), appSource.indexOf('];', appSource.indexOf('const PRESETS')));
    const pairs = presets.match(/\[\d+, \d+\]/g) ?? [];
    expect(pairs).toHaveLength(10);
    const text = about.body.textContent ?? '';
    for (const pair of pairs) expect(text).toContain(`{${pair.slice(1, -1).replace(', ', ',')}}`);
  });
});

describe('the About page', () => {
  it('has its own title and one h1', () => {
    expect(about.title).toBe('About Poincaré Paint');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
  });

  it('has the sections a new visitor needs, in heading order', () => {
    const h2 = [...about.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual(['What it is', 'Who it is for', "What's inside", 'How to use it', 'Sign-in and what is stored', 'Limits', 'Where it came from']);
    const levels = [...about.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });

  it('names the four tools', () => {
    const text = about.body.textContent ?? '';
    for (const tool of ['Freehand', 'Geodesic', 'Measure', 'Move']) expect(text).toContain(tool);
    for (const tool of ["'Freehand'", "'Geodesic'", "'Measure'", "'Move'"]) expect(appSource).toContain(tool);
  });

  it('has landmarks, links back to the app and to the source folder', () => {
    expect(about.querySelector('header')).not.toBeNull();
    expect(about.querySelector('main')).not.toBeNull();
    expect(about.querySelector('footer a')?.getAttribute('href')).toBe('./');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://github.com/pisanuw/claude-built-apps/tree/main/poincare-paint');
  });

  it('is built as its own page, so /about.html loads directly', () => {
    expect(ABOUT_HREF).toBe('about.html');
    expect(readFileSync('vite.config.ts', 'utf8')).toMatch(/about:\s*'about\.html'/);
    expect(aboutHtml).toContain('<script type="module" src="/src/about.ts"></script>');
  });
});
