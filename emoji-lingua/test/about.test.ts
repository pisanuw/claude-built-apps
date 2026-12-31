// @vitest-environment jsdom
// The introduction on the main page (src/public/index.html) and the About page (src/public/about.html).
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { DictionaryTranslator } from '../src/ai.js';
import { EMOJI_TO_WORD, PHRASES, WORD_TO_EMOJI } from '../src/generated-dictionary.js';
import { translate } from '../src/translate.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'public');
const read = (f: string) => readFileSync(`${publicDir}/${f}`, 'utf8');
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const indexHtml = read('index.html');
const index = parse(indexHtml);
const aboutHtml = read('about.html');
const about = parse(aboutHtml);
const fmt = (n: number) => n.toLocaleString('en-US');

describe('the introduction on the main page', () => {
  const intro = index.querySelector('header #intro')!;

  it('sits in the header, under the tagline', () => {
    expect(intro).not.toBeNull();
    expect(intro.previousElementSibling?.className).toBe('sub');
  });

  it('says what it is, who it is for, what is inside, how to start and that no sign-in is needed', () => {
    const text = intro.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('for anyone who likes emoji');
    expect(text).toContain(`${fmt(Object.keys(WORD_TO_EMOJI).length)} English words and phrases`);
    expect(text).toContain(`${fmt(Object.keys(EMOJI_TO_WORD).length)} emoji`);
    expect(text).toContain('press Translate');
    expect(text).toContain('No sign-in');
    const sentences = text.replace('About Emoji Lingua', '').split(/\.\s/);
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    expect(sentences.length).toBeLessThanOrEqual(5);
  });

  it('ends with a link to the About page, and the footer links there too', () => {
    const last = intro.querySelector('a:last-child')!;
    expect(last.textContent).toBe('About Emoji Lingua');
    expect(last.getAttribute('href')).toBe('about.html');
    expect(index.querySelector('footer a')?.getAttribute('href')).toBe('about.html');
  });

  it('no longer tells a visitor about an AI key they cannot set', () => {
    expect(index.body.textContent).not.toMatch(/AI key/);
  });
});

describe('the About page', () => {
  it('is served next to the main page', async () => {
    const app = createApp({ translator: new DictionaryTranslator(), publicDir });
    const res = await request(app).get('/about.html');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/html/);
    expect(res.text).toContain('<title>About Emoji Lingua</title>');
  });

  it('has its own title and one h1', () => {
    expect(about.title).toBe('About Emoji Lingua');
    expect(about.querySelectorAll('h1')).toHaveLength(1);
  });

  it('has the sections a new visitor needs, in heading order', () => {
    const h2 = [...about.querySelectorAll('h2')].map((h) => h.textContent);
    expect(h2).toEqual(['What it is', 'Who it is for', "What's inside", 'How to use it', 'Sign-in and what is stored', 'Limits', 'Where it came from']);
    const levels = [...about.querySelectorAll('h1, h2, h3')].map((h) => Number(h.tagName[1]));
    levels.forEach((l, i) => i > 0 && expect(l - levels[i - 1]).toBeLessThanOrEqual(1));
  });

  it('gives the dictionary counts the app really has', () => {
    const text = about.body.textContent!;
    expect(text).toContain(fmt(Object.keys(WORD_TO_EMOJI).length));
    expect(text).toContain(fmt(Object.keys(EMOJI_TO_WORD).length));
    expect(text).toContain(fmt(PHRASES.length));
  });

  it('shows the worked example as the dictionary translates it', () => {
    const text = about.body.textContent!;
    expect(text).toContain(translate('I love pizza on a rainy night', 'to-emoji').output);
    expect(text).toContain(translate('🐱🍕🌧️😢', 'to-english').output);
    expect(indexHtml).toContain('data-ex="I love pizza on a rainy night"');
    expect(indexHtml).toContain('data-ex="🐱🍕🌧️😢"');
  });

  it('has landmarks, links back to the app and to the source folder', () => {
    expect(about.querySelector('header')).not.toBeNull();
    expect(about.querySelector('main')).not.toBeNull();
    expect(about.querySelector('footer a')?.getAttribute('href')).toBe('./');
    const hrefs = [...about.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://github.com/pisanuw/claude-built-apps/tree/main/emoji-lingua');
  });

  it('uses the main page colours in both themes', () => {
    const tokens = (html: string, re: RegExp) =>
      Object.fromEntries([...(html.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
    for (const re of [/:root\s*\{([^}]*)\}/, /:root\[data-theme="dark"\]\s*\{([^}]*)\}/, /:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/]) {
      const mine = tokens(aboutHtml, re);
      const main = tokens(indexHtml, re);
      expect(Object.keys(mine).length).toBeGreaterThan(5);
      for (const [k, v] of Object.entries(mine)) expect(main[k]).toBe(v);
    }
  });
});
