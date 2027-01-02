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

  it('deploys to Netlify as made-up-chat, with no Supabase schema and one function (milestone 3), switched off', () => {
    const y = readFileSync('deploy/target.yml', 'utf8');
    const settings = y.replace(/#[^\n]*/g, '');
    expect(y).toMatch(/^provider: netlify$/m);
    expect(y).toMatch(/^\s+siteName: made-up-chat$/m);
    expect(y).toMatch(/^\s+customDomain: made-up-chat\.pisan\.me$/m);
    expect(y).not.toMatch(/^supabase:/m);
    expect(y).toMatch(/^\s+functionsDir: netlify\/functions$/m);
    // The app key only; the bot check's secret waits for the owner's answer to Q3 (D-48).
    expect(settings).toMatch(/^envPassthrough:\n {2}- MADE_UP_CHAT_APP_KEY\n\n/m);
    expect(settings).not.toContain('TURNSTILE_SECRET_KEY');
    // AC-26: shipped switched off: no build switch in the file's settings.
    expect(settings).not.toMatch(/VITE_FREE_REPLIES/);
    expect(settings).not.toMatch(/^env:/m);
  });
});

describe("the README's sentence on analytics (R1.1-1)", () => {
  // The deploy adds the platform's hw-events.js (scripts/site-analytics.mjs), which sends events to the platform's
  // app-events function; that stores them in platform.app_events. Each kind of event the page sends and each column
  // the server stores is named in the README: a new kind or a new column fails here until the README says so.
  const events = readFileSync('../platform/src/analytics/hw-events.js', 'utf8');
  const migration = readFileSync('../platform/supabase/shared/0014_app_events.sql', 'utf8');
  const service = readFileSync('../platform/src/analytics/service.ts', 'utf8');
  const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
  const KINDS: Record<string, string> = {
    pageview: 'the page, the site you came from',
    engaged: 'how long the page was open',
    outbound: 'the sites of links you follow out of it',
    error: 'up to three script errors with quoted text, email addresses and long numbers taken out',
  };
  // Every column of platform.app_events but its row number.
  const COLUMNS: Record<string, string> = {
    at: 'when it happened',
    app: 'names this app',
    name: 'that a picture was saved, shared or shown to press and hold',
    path: 'the page',
    visitor: 'a visitor code that changes every day',
    referrer: 'the site you came from',
    device: 'the kind of device (phone, tablet or computer)',
    value: 'how long the page was open',
    props: 'with the look',
  };

  it("names every kind of event the page sends, and the app's own event", () => {
    const kinds = new Set([...events.matchAll(/\bn: '(\w+)'/g), ...events.matchAll(/\btrack\('(\w+)'/g)].map((m) => m[1]));
    expect([...kinds].sort()).toEqual(Object.keys(KINDS).sort());
    for (const said of Object.values(KINDS)) expect(readme).toContain(said);
    expect(readme).toContain('that a picture was saved, shared or shown to press and hold, with the look.');
    expect(readme).toContain('Never what you type or the photo.');
    // Milestone 2: what is typed leaves only when replies are asked for (AC-25).
    expect(readme).toContain('None of it is saved: a reload starts again. None of it is sent anywhere unless you press "Suggest replies" or "Try again".');
    expect(readme).not.toContain('Nothing is sent anywhere');
  });

  it('names every column the server stores with an event, and the three kinds of device', () => {
    const table = /create table if not exists platform\.app_events \(([\s\S]*?)\n\);/.exec(migration)![1];
    const columns = [...table.matchAll(/^\s+(\w+) /gm)].map((m) => m[1]).filter((c) => c != 'id');
    expect(columns.sort()).toEqual(Object.keys(COLUMNS).sort());
    const inserted = /insert into platform\.app_events \(([^)]*)\)/.exec(migration)![1].split(',').map((c) => c.trim());
    for (const c of inserted) expect(Object.keys(COLUMNS)).toContain(c);
    for (const said of Object.values(COLUMNS)) expect(readme).toContain(said);
    expect(/device text check \(device in \(([^)]*)\)\)/.exec(migration)![1]).toBe("'mobile', 'tablet', 'desktop'");
    expect(service).toContain('p_device: deviceOf(ua)');
    // The address is only an input to the day's hash; no column holds it.
    expect(columns).not.toContain('ip');
    expect(readme).toContain('with a key it replaces each day, and does not store the address');
  });
});

describe("the README on AI replies and the key (milestone 2)", () => {
  const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
  const replies = readFileSync('src/replies.ts', 'utf8');
  const ai = readFileSync('src/ai.ts', 'utf8');

  it('says what is sent, to whom, and what never is, as src/replies.ts does it', () => {
    expect(readme).toContain('the last 20 that have text, each cut to 500 characters');
    expect(replies).toContain('export const LAST_MESSAGES = 20;');
    expect(replies).toContain('export const TEXT_MAX = 500;');
    expect(readme).toContain('The photo, the name, the title, the times and the reactions are never sent.');
    expect(readme).toContain('straight to Anthropic, with your key');
  });

  it('says where the key is kept and how to forget it, as src/ai.ts does it', () => {
    expect(readme).toContain('as `hintwise.anthropicKey`) until you press "Forget my key" or clear the site\'s data');
    expect(ai).toContain("export const KEY_STORAGE = 'hintwise.anthropicKey';");
    expect(readme).toContain('It is sent only to Anthropic, with your requests.');
  });
});

describe('R2.1-1: every promise that words stay on the device carries the condition of AC-25', () => {
  it('in the search description, the link preview, the link picture\'s text and the package description', () => {
    for (const file of ['index.html', 'scripts/og-image.mjs', 'package.json', 'README.md']) {
      const text = readFileSync(file, 'utf8').replace(/\s+/g, ' ');
      for (const m of text.matchAll(/stays? on your device[^.]*\.|leaves? your device[^.]*\./gi)) {
        expect(m[0], `${file}: ${m[0]}`).toMatch(/unless you ask for AI replies/);
      }
      expect(text, file).not.toMatch(/nothing (you type|typed)[^.]*(leaves|sent)/i);
    }
    expect(meta('name', 'description')).toBe('Write both sides of a made-up chat and save it as a phone-screen picture. Free, no account; what you type stays on your device unless you ask for AI replies.');
    expect(meta('property', 'og:description')).toBe(meta('name', 'description'));
  });
});

describe('the README on free replies (milestone 3)', () => {
  const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
  const server = readFileSync('src/server/replies.ts', 'utf8');

  it('says they are not switched on, what runs first, where the words go and that they are not stored, as the code does it', () => {
    expect(readme).toContain('are built but not switched on yet');
    expect(readme).toContain('a Cloudflare check runs first');
    expect(readme).toContain("through the HintWise gateway to Anthropic. Neither this app's server nor the gateway stores the words.");
    // The function writes nothing to a log (test/server.test.ts checks it by running it too).
    expect(server).not.toMatch(/console\./);
    expect(readFileSync('netlify/functions/api.ts', 'utf8')).not.toMatch(/console\./);
  });
});

describe('AC-33: the README, for a reader who is not a developer (milestone 4)', () => {
  const raw = readFileSync('README.md', 'utf8');
  const readme = raw.replace(/\s+/g, ' ');
  // Everything a visitor reads comes before the part for developers.
  const forReaders = readme.slice(0, readme.indexOf('## For developers'));

  it('says what the app does and for whom, how to use it, and where it is', () => {
    expect(forReaders).toContain('Write both sides of a chat and save it as a picture of a phone screen. It is for anyone who makes up chats for fun');
    expect(forReaders).toContain('## How to use it');
    expect(forReaders).toContain('https://made-up-chat.hintwise.org');
    expect(readme.indexOf('## For developers')).toBeGreaterThan(readme.indexOf('## Limitations'));
  });

  it('says what is kept and where, and how to forget the key, as src/ai.ts does it', () => {
    expect(forReaders).toContain('## What is kept, and where');
    expect(forReaders).toContain('**To forget your key:** press "Forget my key" under "AI replies".');
    const app = readFileSync('src/ui/replies.ts', 'utf8');
    expect(app).toContain("forget: 'Forget my key',");
    expect(app).toContain("heading: 'AI replies',");
    expect(app).toMatch(/type: 'password'/);
    expect(forReaders).toContain('The key field is a password field');
  });

  it('says it is not connected with the three companies, and names limitations, the guessed light looks among them', () => {
    expect(forReaders).toContain('Made-Up Chat is not made by or connected with Anthropic, WhatsApp or Meta.');
    expect(forReaders).toContain('## Limitations');
    expect(forReaders).toContain('the light looks, a few icons and some spacing are guesses');
  });

  it('shows the demo picture, a GIF of the app with a description for people who cannot see it', () => {
    const alt = /!\[([^\]]{40,})\]\(demo\.gif\)/.exec(raw);
    expect(alt).not.toBeNull();
    const gif = readFileSync('demo.gif');
    expect(gif.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    expect(gif.length).toBeLessThan(1_000_000);
  });
});
