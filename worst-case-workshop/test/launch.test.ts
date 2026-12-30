// @vitest-environment jsdom
/**
 * The launch release (SPEC CR-3): L-1, the paragraph under section 5's "Personal data" table and the changed "Kept
 * until" of "Your email and name", word for word in the spec's words, in `src/ui/privacy.ts`, on About after the six
 * rows and in the README after its rows (AC-33, AC-41); L-5, AC-43, who the app is for, directly under About's
 * heading; and L-4, AC-44, the link preview tags of the built page and `og.png`, read from a real `vite build`.
 * e2e/launch.spec.ts does About and the served files in Chromium.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountApp, type App } from '../src/ui/app';
import { PRIVACY_M1, PRIVACY_M5, PRIVACY_SIGN_IN } from '../src/ui/privacy';
import { ABOUT_FOR_WHOM } from '../src/ui/states';
import type { Store } from '../src/ui/storage';

/** SPEC section 5, the paragraph under the "Personal data" table (CR-3, Junior, 2026-12-30), copied by hand. */
const SPEC_SIGN_IN =
  'Signing in also keeps a few things in this browser. While you are signed in, it keeps your sign-in, until you press "Sign out" or "Delete my account", or the page finds that the sign-in has ended. That is your email address, your account\'s id, the keys that keep you signed in, how you signed in, the account\'s dates (such as when it was made and last signed in), your name and picture address where the account has them and, if you have used Google sign-in, Google\'s own id for you. After you sign in with Google it can also hold a key that Google issued for your basic profile, until the sign-in is next renewed or you sign out. Asking for a code by email keeps a random id for this browser. The id is sent with each request for a code and each code you type, and the sign-in service uses it against abuse. The 30-day record of code requests holds it only in hashed form. The id stays after "Sign out" and after "Delete my account", until you clear this site\'s data. The time a code was last emailed to you is kept until your next sign-in, or until you clear this site\'s data. Pressing "Sign in with Google" keeps a one-time value that checks Google\'s answer. It stays, whether or not you finish signing in, until you clear this site\'s data or sign out after any sign-in.';
/** SPEC section 5, row "Your email and name", "Kept until" (CR-3). */
const SPEC_EMAIL_KEPT =
  'They are kept until you delete your account; a record of each emailed-code request, with the address and IP hashed, is kept for 30 days. This browser also keeps some things for the sign-in, named at the end of this section.';
/** SPEC AC-43, the quoted sentence. */
const SPEC_FOR_WHOM =
  'Worst Case Workshop is for anyone who likes a puzzle; you need no programming background. In a class on sorting, students can try to beat an average shuffle and then par, and a teacher can use "Watch the adversary" to show an input that is decided only when the sort forces it.';
/** SPEC AC-44's description, which must also be the page's own `meta name="description"`. */
const SPEC_DESCRIPTION =
  "Arrange 20 cards to make quicksort work as hard as possible, see the count at once, and try to beat McIlroy's adversary. Free, no sign-in needed.";
/** The sentence CR-3 replaced: it named only the email and only "Sign out". */
const OLD_EMAIL_KEPT = 'While you are signed in, this browser also keeps your sign-in, with your email, until you sign out.';

/** The text with its line breaks and runs of spaces made single spaces, as a reader sees it. */
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * In a working copy beside hintwise-workflow (the build sessions), the spec itself is read too, so that a change of
 * its words fails here at once; CI and the app's mirror have no such folder and keep the hand copies above.
 */
const SPEC_PATH = '../../hintwise-workflow/projects/worst-case-workshop/spec/SPEC.md';
const HAS_SPEC = fs.existsSync(SPEC_PATH);

describe('CR-3 L-1: what the sign-in keeps in this browser, in the spec\'s words', () => {
  it('privacy.ts holds the paragraph and the new "Kept until" of "Your email and name", word for word', () => {
    expect(PRIVACY_SIGN_IN).toBe(SPEC_SIGN_IN);
    const email = PRIVACY_M5.find((r) => r.name === 'Your email and name')!;
    expect(email.sentences[0]).toBe(SPEC_EMAIL_KEPT);
    const all = JSON.stringify([PRIVACY_M1, PRIVACY_M5, PRIVACY_SIGN_IN]);
    expect(all).not.toContain(OLD_EMAIL_KEPT);
    expect(all).not.toContain('with your email, until you sign out');
  });

  it.skipIf(!HAS_SPEC)('and they are what SPEC.md says now (read from hintwise-workflow when it is beside the repository)', () => {
    const spec = fs.readFileSync(SPEC_PATH, 'utf8');
    const under = spec.indexOf('Under the rows, at the end of "What is stored"');
    expect(under).toBeGreaterThan(0);
    const line = spec.slice(under).split('\n').find((l) => l.startsWith('"Signing in'))!;
    expect(line.slice(1, -1)).toBe(PRIVACY_SIGN_IN);
    const row = spec.split('\n').find((l) => l.startsWith('| Your email and name |'))!;
    const cells = row.split(' | ').map((c) => c.replace(/^\| | \|$/g, ''));
    expect(cells[2]).toBe(PRIVACY_M5[0].sentences[0]);
    expect(spec).toContain(`in these words: "${ABOUT_FOR_WHOM}" (launch)`);
    expect(spec).toContain(`\`og:description\` "${SPEC_DESCRIPTION}"`);
  });

  it('the README prints the paragraph after the six rows, as the last paragraph of "What is stored and where"', () => {
    const readme = fs.readFileSync('README.md', 'utf8');
    const start = readme.indexOf('\n## What is stored and where\n');
    const end = readme.indexOf('\n## ', start + 4);
    const section = readme.slice(start, end);
    const paragraphs = section.split(/\n\s*\n/).map(flat).filter(Boolean);
    expect(paragraphs.at(-1)).toBe(SPEC_SIGN_IN);
    const lastRow = PRIVACY_M5.at(-1)!;
    expect(paragraphs.at(-2)).toBe(flat(`**${lastRow.name}.** ${lastRow.sentences.join(' ')}`));
    expect(flat(section)).toContain(`**Your email and name.** ${SPEC_EMAIL_KEPT}`);
    expect(readme).not.toContain('with your\nemail, until you sign out');
    expect(flat(readme)).not.toContain(OLD_EMAIL_KEPT);
  });

  it('"Delete your data" agrees with section 5: the shared sign-in can stay, and clearing site data removes the sign-in\'s keys (CR-3 follow-up)', () => {
    const readme = fs.readFileSync('README.md', 'utf8');
    const start = readme.indexOf('\n## Delete your data\n');
    const section = flat(readme.slice(start, readme.indexOf('\n## ', start + 4)));
    const bullets = section.split(' - ').slice(1);
    const clear = bullets.find((b) => b.startsWith("Clearing this site's data"))!;
    expect(clear).toBe(
      "Clearing this site's data in your browser removes your cards, your best, your light or dark choice, the arrangements saved in this browser and what the sign-in keeps in this browser, which signs you out here.",
    );
    const account = bullets.find((b) => b.startsWith('"Delete my account"'))!;
    expect(account).toBe(
      '"Delete my account", in the panel that opens from your name at the top of the page, removes everything above that belongs to your account, and your sign-in; if your sign-in is also used by an app outside HintWise, the sign-in itself stays and the page tells you to email support@hintwise.org.',
    );
    // The same exception, in the words of the row "Your email and name" (section 5, "Deleted by").
    expect(account).toContain(PRIVACY_M5[0].sentences[1].slice('"Delete my account" removes them; '.length));
    expect(section).not.toContain('removes your sign-in and everything');
  });
});

class MemoryStore implements Store {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

const html = fs.readFileSync('index.html', 'utf8');
const bodyHtml = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
let app: App | null = null;
const openAbout = () => {
  document.body.innerHTML = bodyHtml;
  history.replaceState(null, '', '#/about');
  app = mountApp(document.getElementById('main')!, { store: new MemoryStore(), random: () => 0, columns: () => 10 });
  return document.getElementById('main')!;
};

describe('About (`#/about`)', () => {
  beforeEach(() => {
    history.replaceState(null, '', '#/');
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    app?.destroy();
    app = null;
  });

  it('AC-43: directly under the heading, before "How it counts", it says who the app is for, word for word', () => {
    const main = openAbout();
    expect(app!.route()).toBe('about');
    const heading = main.querySelector('h2')!;
    expect(heading.textContent).toBe('About');
    const next = heading.nextElementSibling!;
    expect(next.tagName).toBe('P');
    expect(next.textContent).toBe(SPEC_FOR_WHOM);
    expect(ABOUT_FOR_WHOM).toBe(SPEC_FOR_WHOM);
    // "How it counts" comes after it, and nothing else stands between.
    expect(next.nextElementSibling!.querySelector('h3')!.textContent).toBe('How it counts');
    const order = [...main.querySelectorAll('h2, p.for-whom, #how-it-counts, #what-is-stored')].map((e) => e.textContent!.slice(0, 20));
    expect(order).toEqual(['About', SPEC_FOR_WHOM.slice(0, 20), 'How it counts', 'What is stored']);
  });

  it('AC-33 (CR-3): "What is stored" ends with the paragraph, after the six rows, as one paragraph in the spec\'s words', () => {
    const main = openAbout();
    const stored = main.querySelector('#what-is-stored')!.closest('section')!;
    const rows = [...stored.querySelectorAll('.stored-row')];
    expect(rows).toHaveLength(6);
    const last = stored.lastElementChild!;
    expect(last.tagName).toBe('P');
    expect(last.textContent).toBe(SPEC_SIGN_IN);
    expect(last.previousElementSibling).toBe(rows[5]);
    expect(stored.querySelectorAll('p')).toHaveLength(1);
    const email = rows.find((r) => r.querySelector('h4')!.textContent === 'Your email and name')!;
    expect(email.querySelector('li')!.textContent).toBe(SPEC_EMAIL_KEPT);
    expect(main.textContent).not.toContain(OLD_EMAIL_KEPT);
  });
});

/** AC-44: a real build, read as sent: the head of `index.html` with no script run, and the PNG's header. */
describe('AC-44 the link preview of the built page', () => {
  let dist = '';
  beforeAll(() => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-launch-'));
    execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
      env: { ...process.env, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
      stdio: 'pipe',
    });
  }, 120_000);

  /** Every `<meta>` of the head as written, its attributes read with no parser that runs scripts. */
  const metas = () => {
    const sent = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const head = sent.slice(0, sent.indexOf('</head>'));
    return [...head.matchAll(/<meta\b([^>]*)>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/([a-z:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
  };
  const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const one = (attr: 'property' | 'name', key: string) => {
    const found = metas().filter((m) => m[attr] === key);
    expect(found, `${attr}="${key}"`).toHaveLength(1);
    return decode(found[0].content);
  };

  it('holds each tag once, with the spec\'s values and absolute addresses on hintwise.org', () => {
    expect(one('property', 'og:title')).toBe('Worst Case Workshop');
    expect(one('property', 'og:description')).toBe(SPEC_DESCRIPTION);
    expect(one('property', 'og:image')).toBe('https://worst-case-workshop.hintwise.org/og.png');
    expect(one('property', 'og:url')).toBe('https://worst-case-workshop.hintwise.org/');
    expect(one('property', 'og:type')).toBe('website');
    expect(one('name', 'twitter:card')).toBe('summary_large_image');
    for (const url of [one('property', 'og:image'), one('property', 'og:url')]) {
      expect(new URL(url).protocol).toBe('https:');
      expect(new URL(url).host).toBe('worst-case-workshop.hintwise.org');
    }
  });

  it('og:description equals the page\'s own meta description, which is unchanged', () => {
    expect(one('name', 'description')).toBe(SPEC_DESCRIPTION);
    expect(one('property', 'og:description')).toBe(one('name', 'description'));
  });

  it('dist/og.png is a PNG of 1200 by 630 pixels, under 150 KB, and the one in public/', () => {
    const png = fs.readFileSync(path.join(dist, 'og.png'));
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString('ascii')).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(png.length).toBeLessThan(150 * 1024);
    expect(png.equals(fs.readFileSync('public/og.png'))).toBe(true);
    // Static: one image, no animation chunk.
    expect(png.includes(Buffer.from('acTL'))).toBe(false);
  });
});
