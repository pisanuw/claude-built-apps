// AC-15 (without scripts), AC-17 (the app's own name, words and pictures) and the deploy file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');
const head = html.slice(0, html.indexOf('</head>'));
const OTHERS = /claude|anthropic|whatsapp|meta\b/i;

const meta = (attr: string, name: string) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(head)?.[1];

describe('the page', () => {
  it('AC-17: says it is not made by or connected with the three companies, and that it is for jokes', () => {
    expect(html).toContain('Made-Up Chat is not made by or connected with Anthropic, WhatsApp or Meta.');
    expect(html).toContain('Free. For jokes and examples; do not pass a made-up chat off as real.');
  });

  it("AC-17: the title, description, og: tags and favicon are the app's own and name no other company", () => {
    const title = /<title>([^<]*)<\/title>/.exec(head)![1];
    expect(title).toContain('Made-Up Chat');
    const tags = [title, meta('name', 'description'), ...[...head.matchAll(/<meta property="og:[^"]+" content="([^"]*)"/g)].map((m) => m[1])];
    expect(tags.length).toBeGreaterThanOrEqual(9);
    for (const t of tags) expect(t).not.toMatch(OTHERS);
    expect(meta('property', 'og:image')).toBe('https://made-up-chat.hintwise.org/og.png');
    expect(meta('property', 'og:url')).toBe('https://made-up-chat.hintwise.org/');
    const icon = /<link rel="icon" href="([^"]*)"/.exec(head)![1];
    expect(icon.startsWith('data:image/svg+xml,%3Csvg')).toBe(true);
    const svg = decodeURIComponent(icon.slice('data:image/svg+xml,'.length));
    expect(svg).not.toMatch(OTHERS);
    expect(icon).not.toMatch(/[ <>#{}|^\\]/);
  });

  it('AC-17: the link picture is 1200 by 630', () => {
    const png = readFileSync('public/og.png');
    expect(png.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it('AC-15: says it needs JavaScript when scripts are off', () => {
    expect(html).toMatch(/<noscript>[^<]*<p[^>]*>Made-Up Chat needs JavaScript/);
  });

  it('adds no footer, no analytics and no sitemap itself (the deploy does), and body is not a row flexbox', () => {
    expect(html).not.toContain('data-site-footer');
    expect(html).not.toContain('hw-events.js');
    const css = readFileSync('src/styles.css', 'utf8');
    expect(css).not.toMatch(/(^|\n)body\s*\{[^}]*display:\s*flex/);
  });

  it('deploys to Netlify as made-up-chat, with no Supabase schema and no functions', () => {
    const y = readFileSync('deploy/target.yml', 'utf8');
    expect(y).toMatch(/^provider: netlify$/m);
    expect(y).toMatch(/^\s+siteName: made-up-chat$/m);
    expect(y).toMatch(/^\s+customDomain: made-up-chat\.pisan\.me$/m);
    expect(y).not.toMatch(/^supabase:/m);
    expect(y).toMatch(/^\s+functionsDir: ''$/m);
  });
});

describe("the README's sentence on analytics (R1.1-1)", () => {
  // The deploy adds the platform's hw-events.js (scripts/site-analytics.mjs). Each kind of event it sends is named in
  // the README; a new kind there fails here until the README says so.
  const events = readFileSync('../platform/src/analytics/hw-events.js', 'utf8');
  const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
  const SAID: Record<string, string> = {
    pageview: 'the page, the site you came from',
    engaged: 'how long the page was open',
    outbound: 'the sites of links you follow out of it',
    error: 'up to three script errors with quoted text, email addresses and long numbers taken out',
  };

  it('names every kind of event the analytics sends, and the app\'s own event', () => {
    const kinds = new Set([...events.matchAll(/\bn: '(\w+)'/g), ...events.matchAll(/\btrack\('(\w+)'/g)].map((m) => m[1]));
    expect([...kinds].sort()).toEqual(Object.keys(SAID).sort());
    for (const said of Object.values(SAID)) expect(readme).toContain(said);
    expect(readme).toContain('that a picture was saved, shared or shown to press and hold, with the look. Never what you type or the photo.');
    expect(readme).toContain('None of it is sent anywhere or saved');
    expect(readme).not.toContain('Nothing is sent anywhere');
  });
});
