// @vitest-environment jsdom
/**
 * The site's files and the About page: AC-22 (the About page, signed out and signed in: the TMDB logo smaller than the
 * app's name, both notices, every M1 row of the personal data table with the sentence above it, the admin sentence,
 * what this browser keeps and the 30-day code log, and how to delete; nothing of later milestones), AC-23 (noindex in
 * the page and in `_headers`, robots.txt, target.yml and deploy.yml), the theme switch copied unchanged (AC-24's
 * switch), the colour pairs of both themes, and the invitation code's unit rules (AC-5).
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { aboutPage, ADMIN_SENTENCE, ABOVE_TABLE, CODE_LOG, DATA_ROWS, SUGGESTIONS_TEXT, TMDB_NOTICE_1, TMDB_NOTICE_2 } from '../src/ui/about';
import { codeFromHash, forgetCode, freshHeld, INVITE_KEY, INVITE_MAX_MS, inviteLink, keepCode, keptCode, normalizeCode, type KeyStore } from '../src/core/invite';
import { validTitle } from '../src/core/title';
import { FACTS_DISCLOSURE, ratingLabel } from '../src/core/words';
import { makeBackend, BackendError } from '../src/app/backend';
import { authSource } from '../src/app/auth-source';
import { App } from '../src/ui/app';

const read = (f: string) => fs.readFileSync(f, 'utf8');

describe('AC-22: the About page', () => {
  it('holds the logo, both TMDB notices, the admin sentence, the table and its sentence, what the browser keeps, and how to delete', () => {
    const page = aboutPage();
    const text = page.textContent!;
    const logo = page.querySelector<HTMLImageElement>('img.tmdb-logo')!;
    expect(logo.getAttribute('src')).toBe('tmdb-logo.svg');
    expect(logo.getAttribute('alt')).toBe('TMDB');
    expect(Number(logo.getAttribute('height'))).toBeLessThan(64);
    expect(text).toContain('This product uses the TMDB API but is not endorsed or certified by TMDB.');
    expect(text).toContain('This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.');
    expect([TMDB_NOTICE_1, TMDB_NOTICE_2].every((n) => text.includes(n))).toBe(true);
    expect(text).toContain('The person who runs HintWise controls the database and could read it outside this app. For this app, take that to be the person who started the pair.');
    expect(text).toContain(ADMIN_SENTENCE);
    expect(text).toContain(ABOVE_TABLE);
    const rows = [...page.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('th')!.textContent);
    expect(rows).toEqual(DATA_ROWS.map((r) => r[0]));
    expect(rows).toHaveLength(12);
    // CR-9: neither is shown when the other joined
    const pairRow = [...page.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('th')!.textContent === 'Your pair, and when you joined it')!;
    expect(pairRow.querySelectorAll('td')[2].textContent).toBe('The two of you see that you are paired; neither is shown when the other joined; the database\'s administrator');
    // R1.1-3: the function gets the sign-in token (email address and name) with every grid request
    const processors = [...page.querySelectorAll('tbody tr')][0].querySelectorAll('td');
    expect(processors[processors.length - 1].textContent).toBe('Supabase; Resend, which sends the sign-in code email; Google, if you sign in with Google; Netlify, which runs this app\'s server function, sees them in passing when the page asks it for film information; it keeps none');
    for (const must of ['email address', 'first and last used', 'pair', 'sharing choice', 'invitation', 'ratings', 'Keep to myself', 'Poster', 'decades you picked', 'Visits']) expect(rows.join(' ')).toContain(must);
    // milestone 2: the download column, and both controls with what they do
    expect([...page.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual(['What', 'Where', 'Kept until', 'Who sees it', 'In your download', 'Who processes it']);
    expect(DATA_ROWS.map((r) => r[4])).toEqual(['No (it is your account\'s, not this app\'s)', 'Yes', 'Yes (when you joined)', 'Yes', 'No', 'Yes (your own presses; never the other person\'s answer)', 'Yes', 'No', 'No', 'No', 'No', 'No']);
    // milestone 3: the presses, the imported file and the names searched, and what a press tells the other
    for (const must of ['"We watched this together" presses', 'episode count from an import', 'Title names searched', 'A file you import']) expect(rows.join(' ')).toContain(must);
    const fileRow = [...page.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('th')!.textContent!.startsWith('A file you import'))!;
    expect([...fileRow.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['Your browser\'s memory only; it is never sent', 'Until you close or leave the page', 'You', 'No', 'None']);
    expect(text).toContain('You are not told their answer.');
    expect(text).toContain('the titles you pressed "We watched this together" on');
    expect(text).toContain('press "Download my data"');
    expect(text).toContain('press "Delete my data"');
    expect(text).toContain('the decades you picked for the grid;');
    expect(text).toContain('never what they thought. "Keep to myself" takes a title out of it.');
    expect(text).toContain('until you press "Sign out"');
    expect(text).toContain('random browser id');
    expect(text).toContain('for at most 1 hour');
    expect(text).toContain('light or dark');
    expect(text).toContain(CODE_LOG);
    expect(text).toContain('30 days');
    expect(text).toContain('Delete my account');
    // milestone 4: New for both, what it can tell, and that nothing of it is kept
    expect(text).toContain(SUGGESTIONS_TEXT);
    expect(text).toContain('whether the other person has rated enough (yes or no), never how many.');
    expect(text).toContain('a title kept to yourself still counts as marked');
    expect(text).toContain('"Test my suggestions" shows each of you your own numbers only.');
    // CR-34 option (b) in the owner's plain words (AC-22), and the "never shows" sentence limited to normal use
    expect(text).toContain("If the other person in your pair uses programming tools to get around the app, they can find out what you thought of a title they choose, such as whether you liked it, without rating it themselves. This is accepted because a pair is just two people, one invited by the other.");
    expect(text).toContain("When the app is used normally, it never shows their ratings or scores as numbers, or which of their titles led to it, and the order comes from your ratings only.");
    expect(text).not.toMatch(/\. It never shows their ratings/);
    // CR-36: the freshness sentence says what section 5 says, and ends "never their rating"
    expect(text).toContain("Whether a title's stored facts are fresh or already fetched can show that the other person (or you, on another device) looked the title up, tapped, imported or rated it lately, or liked a title that TMDB recommends it for; never their rating. \"Keep to myself\" does not hide this.");
    expect(text).not.toContain('looked it up or marked it lately; never what they thought');
    expect(rows).toHaveLength(12);
    // milestone 5: the Loved switch, the two Show lists and what a missing title tells (S3-5), We disagree, the intents
    expect(rows.join(' ')).toContain('"Share my Loved list"');
    expect(rows.join(' ')).toContain('"Want to see" and "Not for me"');
    expect(text).toContain('"Show me" and "Show <their name>", only while you have both switched on "Share my Loved list": each of you sees the titles the other rated Loved that you have not seen, and which of your own Loved titles the other has not seen. Never another rating.');
    expect(text).toContain('So after you take back "We watched this together", you can tell whether they had answered.');
    // R5.1-1: what a title missing from Show me can mean, and no promise that it tells nothing
    expect(text).toContain('A title missing from Show me is one they did not rate Loved, one they keep to themselves, or one your own ratings score below 0.');
    expect(text).not.toContain('nothing definite');
    // CR-42: the person's own kept title among the reasons
    expect(text).toContain('is one they marked seen or "Not for me" (never which of the two), one you keep to yourself, one you pressed "We watched this together" on, or one they answered a "Seen it?" about, whatever they answered.');
    expect(text).toContain('"We disagree": for a title you have both rated two or more steps apart, each of you sees the other\'s rating. Nothing about other titles.');
    expect(text).toContain('"Want to see" is shown to you only.');
    expect(text).toContain('your "Want to see" and "Not for me"), the titles you pressed "We watched this together" on, your sharing choices');
    // only what milestone 5 has
    for (const later of ['Tonight', 'JustWatch']) expect([later, text.includes(later)]).toEqual([later, false]);
  });

  it('is reachable signed out and signed in, and its logo is smaller than the app\'s name in the stylesheet', async () => {
    history.replaceState(null, '', '/#/about');
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const app = new App({ root, backend: null, auth: null, storage: null, win: window, now: () => 0 });
    app.start();
    expect(root.textContent).toContain(TMDB_NOTICE_1);
    expect(root.textContent).toContain('Sign-in is not set up in this build.');
    app.stop();
    const css = read('src/styles.css');
    expect(css).toMatch(/\.tmdb-logo \{[^}]*height: 60px/);
    // the page's own name (.brand, 1.125rem) and the About heading are text; the logo is 60 px tall at most, below the
    // heading size of the page name at its line height
    expect(fs.existsSync('public/tmdb-logo.svg')).toBe(true);
    expect(read('public/tmdb-logo.svg')).not.toMatch(/<script|on\w+=/i);
  });
});

describe('R4.2-1: the README\'s privacy promises match the disclosure (CR-34 option (b))', () => {
  it('limits "stays hidden" to normal use of the app and names both limitations, the disclosure word for word', () => {
    // the README wraps lines at 120 characters: compare its words on one line
    const text = read('README.md').replace(/\s+/g, ' ');
    for (const m of text.matchAll(/[^.]*stays hidden[^.]*\./g)) expect(m[0]).toMatch(/^ ?When the app is used normally, /);
    expect(text).toContain('When the app is used normally, your rating of a title stays hidden from the other person until both of you have rated it, unless you both switch on "Share my Loved list", which shows each of you the titles the other rated Loved.');
    expect(text).not.toContain('## One honest limitation');
    expect(text).toContain('## Two honest limitations');
    expect(text).toContain(FACTS_DISCLOSURE);
    expect(text).toContain("The ratings are hidden from the other person when the app is used normally (apart from what you both choose to share), but whoever runs HintWise's database could read them outside the app.");
    expect(text).not.toMatch(/made-up title facts|outside the app's pages/);
    // R5.1-5: the take-back of "Want to see" and "Not for me" is offered only while the title is on the screen (D-118)
    expect(text).toContain('Press either again, while the title is still on the screen, to take it back.');
    expect(text).not.toContain('Press either again to take it back.');
  });
});

describe('AC-23: search engines are told not to index, and the deploy files', () => {
  it('has the robots meta, the X-Robots-Tag header for every path and a robots.txt that blocks no path (CR-7)', () => {
    expect(read('index.html')).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(read('public/_headers')).toBe('/*\n  X-Robots-Tag: noindex, nofollow\n');
    // crawling allowed, so a crawler reads the noindex; no path blocked and no sitemap named (AC-23 as CR-7 words it)
    const robots = read('public/robots.txt').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
    expect(robots).toEqual(['User-agent: *', 'Disallow:']);
    expect(read('public/robots.txt')).not.toMatch(/sitemap/i);
  });

  it('target.yml: sitemap off, the functions folder, the token by name only, Netlify and the pisan.me name', () => {
    const y = read('deploy/target.yml');
    expect(y).toMatch(/^sitemap: false$/m);
    expect(y).toMatch(/^supabase: true$/m);
    expect(y).toMatch(/^provider: netlify$/m);
    expect(y).toMatch(/^ {2}functionsDir: netlify\/functions$/m);
    expect(y).toMatch(/^ {2}siteName: movie-recommender-934$/m);
    // the site's .netlify.app address is never linked: the page, its files and the README name hintwise.org only
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
    for (const f of [...walk('src'), ...walk('public'), 'index.html', 'README.md']) expect([f, read(f).includes('netlify.app')]).toEqual([f, false]);
    expect(y).toMatch(/^ {2}customDomain: movie-recommender\.pisan\.me$/m);
    expect(y).toMatch(/^ {2}accountSlug: yusuf-pisan$/m);
    expect(y).toMatch(/^envPassthrough:\n {2}- TMDB_READ_TOKEN$/m);
    expect(y).toMatch(/^ {2}VITE_SUPABASE_URL: https:\/\/auth\.hintwise\.org$/m);
    const platform = JSON.parse(read('../platform/supabase.json')) as { anonKey: string };
    expect(y).toContain(`VITE_SUPABASE_ANON_KEY: ${platform.anonKey}`);
    // SPEC question 5: no footer (the owner's answer); one line, and nothing in the page depends on it
    expect(y.match(/^footer:.*$/gm)).toEqual(['footer: false']);
  });

  it('deploy.yml passes TMDB_READ_TOKEN from the repository secret of that name', () => {
    expect(read('../.github/workflows/deploy.yml')).toMatch(/^ {10}TMDB_READ_TOKEN: \$\{\{ secrets\.TMDB_READ_TOKEN \}\}$/m);
  });
});

describe('the light and dark switch and the colours', () => {
  it('is the platform\'s switch, copied unchanged, with the head snippet first', async () => {
    // the platform's files, byte for byte (platform/src/theme/README.md): hw-theme.js, and the head snippet around theme-init.js
    expect(fs.readFileSync('src/lib/hw-theme.js')).toEqual(fs.readFileSync('../platform/src/theme/hw-theme.js'));
    expect(createHash('sha256').update(fs.readFileSync('src/lib/hw-theme.js')).digest('hex')).toBe('8e78682bb6c0f0a30c20687122363ec3a5bf020df14faaa5235a99d065d71d9c');
    const head = read('index.html').split('<head>')[1];
    expect(head.trim().startsWith(`<script>${read('../platform/src/theme/theme-init.js')}</script>`)).toBe(true);
    expect(read('src/main.ts')).toMatch(/import '\.\/lib\/hw-theme\.js';\nimport '\.\/styles\.css';/);
  });

  const luminance = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

  it('meets contrast in both themes: text 4.5:1, borders and the seen frame 3:1; the two dark blocks are the same', () => {
    const css = read('src/styles.css');
    const light = tokens(/:root \{([^}]*)\}/.exec(css)![1]);
    const darkAttr = /:root\[data-theme="dark"\] \{([^}]*)\}/.exec(css)![1];
    const darkDevice = /:root:not\(\[data-theme="light"\]\) \{([^}]*)\}/.exec(css)![1];
    expect(darkAttr.trim()).toBe(darkDevice.trim());
    const dark = tokens(darkAttr);
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    for (const [name, t] of [['light', light], ['dark', dark]] as const) {
      for (const bg of ['bg', 'surface', 'stub', 'pressed']) {
        expect([name, 'text', bg, ratio(t.text, t[bg]) >= 4.5]).toEqual([name, 'text', bg, true]);
        expect([name, 'muted', bg, ratio(t.muted, t[bg]) >= 4.5]).toEqual([name, 'muted', bg, true]);
        expect([name, 'error', bg, ratio(t.error, t[bg]) >= 4.5]).toEqual([name, 'error', bg, true]);
      }
      expect([name, 'on-accent', ratio(t['on-accent'], t.accent) >= 4.5]).toEqual([name, 'on-accent', true]);
      expect([name, 'accent on bg', ratio(t.accent, t.bg) >= 3]).toEqual([name, 'accent on bg', true]);
      expect([name, 'field border', ratio(t['field-border'], t.surface) >= 3]).toEqual([name, 'field border', true]);
      expect([name, 'focus', ratio(t.focus, t.bg) >= 3]).toEqual([name, 'focus', true]);
      expect([name, 'stub edge', ratio(t['stub-edge'], t.stub) >= 1.5]).toEqual([name, 'stub edge', true]);
    }
    expect(dark['g-fill']).toBe('#131314');
    expect(dark['g-stroke']).toBe('#8e918f');
    expect(dark['g-text']).toBe('#e3e3e3');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    // body stays a block (the deploy's footer goes after #app, if it is added at all)
    expect(css).not.toMatch(/body \{[^}]*display:\s*flex/);
  });
});

describe('AC-5: the invitation code in this browser', () => {
  const store = (): KeyStore & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };

  it('reads a code from the hash and from typing, without case, spaces or dashes', () => {
    const code = '0123456789abcdef01234567';
    expect(codeFromHash(`#invite=${code}`)).toBe(code);
    expect(codeFromHash(`#invite=${code.toUpperCase()}`)).toBe(code);
    expect(codeFromHash('#invite=%E0%A4%A')).toBeNull();
    expect(codeFromHash('#invite=short')).toBeNull();
    expect(codeFromHash('#/rate')).toBeUndefined();
    expect(normalizeCode(`0123 4567-89AB cdef 0123 4567`)).toBe(code);
    expect(normalizeCode('x'.repeat(101))).toBeNull();
    expect(normalizeCode(null)).toBeNull();
    expect(inviteLink('https://movie-recommender.hintwise.org', '/', code)).toBe(`https://movie-recommender.hintwise.org/#invite=${code}`);
  });

  it('keeps it at most an hour, and drops what it cannot read; a blocked store keeps nothing and breaks nothing', () => {
    const s = store();
    keepCode(s, 'ab'.repeat(12), 1000);
    expect(keptCode(s, 1000 + INVITE_MAX_MS - 1)).toBe('ab'.repeat(12));
    expect(keptCode(s, 1000 + INVITE_MAX_MS)).toBeNull();
    expect(s.m.has(INVITE_KEY)).toBe(false);
    s.setItem(INVITE_KEY, 'not json');
    expect(keptCode(s, 0)).toBeNull();
    s.setItem(INVITE_KEY, JSON.stringify({ code: 'ab'.repeat(12), at: 5000 }));
    expect(keptCode(s, 4000)).toBeNull(); // a time in the future is not trusted
    keepCode(s, 'cd'.repeat(12), 0);
    forgetCode(s);
    expect(keptCode(s, 1)).toBeNull();
    const blocked: KeyStore = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(() => keepCode(blocked, 'ab'.repeat(12), 0)).not.toThrow();
    expect(keptCode(blocked, 0)).toBeNull();
    expect(() => forgetCode(blocked)).not.toThrow();
    expect(keptCode(null, 0)).toBeNull();
  });

  it('says whether the browser stored the code, and holds a code it could not store for the same hour (R1.2-2)', () => {
    expect(keepCode(store(), 'ab'.repeat(12), 0)).toBe(true);
    expect(keepCode(null, 'ab'.repeat(12), 0)).toBe(false);
    expect(keepCode({ getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => undefined }, 'ab'.repeat(12), 0)).toBe(false);
    const held = { code: 'ab'.repeat(12), at: 1000 };
    expect(freshHeld(held, 1000)).toBe('ab'.repeat(12));
    expect(freshHeld(held, 1000 + INVITE_MAX_MS - 1)).toBe('ab'.repeat(12));
    expect(freshHeld(held, 1000 + INVITE_MAX_MS)).toBeNull();
    expect(freshHeld(held, 999)).toBeNull(); // a time before it was held is not trusted
    expect(freshHeld(null, 1000)).toBeNull();
  });
});

describe('small pieces', () => {
  it('the title check, rating words, and the back end\'s refusals of odd answers', async () => {
    expect(validTitle({ media: 'movie', id: 1, name: 'A', originalName: 'A', year: null, poster: null, language: null, genreIds: [], voteCount: 0 })).toBe(true);
    expect(validTitle({ media: 'movie', id: 1, name: '', originalName: 'A', year: null, poster: null, language: null, genreIds: [], voteCount: 0 })).toBe(false);
    expect(ratingLabel(3)).toBe('Liked');
    expect(ratingLabel(null)).toBe('');
    const client = {
      rpc: async (fn: string) => {
        if (fn === 'throws') throw new Error('network');
        if (fn === 'auth') return { data: null, error: { code: '42501', message: 'x' } };
        if (fn === 'server') return { data: null, error: { code: 'XX000', message: 'x' } };
        if (fn === 'odd') return { data: 'x', error: null };
        return { data: { ok: true }, error: null };
      },
      auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    const kinds = async (f: () => Promise<unknown>) => f().then(() => 'ok', (e: BackendError) => e.kind);
    const api = (status: number, body: string) => async () => new Response(body, { status });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b = (fetcher: () => Promise<Response>) => makeBackend(client as any, fetcher);
    const ok = b(api(200, '{"items":[],"page":1,"more":false}'));
    expect(await kinds(() => ok.rpc('throws'))).toBe('network');
    expect(await kinds(() => ok.rpc('auth'))).toBe('auth');
    expect(await kinds(() => ok.rpc('server'))).toBe('server');
    expect(await kinds(() => ok.rpc('odd'))).toBe('server');
    expect(await kinds(() => ok.rpc('fine'))).toBe('ok');
    expect(await kinds(() => ok.titles('movie', 1))).toBe('ok');
    expect(await kinds(() => b(api(403, '{}')).titles('movie', 1))).toBe('auth');
    expect(await kinds(() => b(api(503, '{}')).titles('movie', 1))).toBe('tmdb');
    expect(await kinds(() => b(api(200, 'junk')).titles('movie', 1))).toBe('tmdb');
    expect(await kinds(() => b(async () => { throw new TypeError('down'); }).titles('movie', 1))).toBe('network');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const none = makeBackend({ ...client, auth: { getSession: async () => ({ data: { session: null } }) } } as any, api(200, '{}'));
    expect(await kinds(() => none.titles('tv', 1))).toBe('auth');
  });

  it('the auth source passes sign-in events on a turn later, and reports a failed read', async () => {
    let cb: ((e: string, s: unknown) => void) | null = null;
    const fake = {
      auth: {
        getSession: async () => ({ data: { session: null }, error: new Error('unreadable') }),
        onAuthStateChange: (f: (e: string, s: unknown) => void) => { cb = f; return { data: { subscription: { unsubscribe: () => { cb = null; } } } }; },
        signOut: async () => ({ error: null }),
      },
    };
    const queued: (() => void)[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const src = authSource(fake as any, (f) => queued.push(f));
    await expect(src.current()).rejects.toThrow('unreadable');
    const seen: unknown[] = [];
    const off = src.subscribe((p) => seen.push(p));
    cb!('SIGNED_IN', { user: { id: 'u1' } });
    expect(seen).toEqual([]);
    queued.shift()!();
    expect(seen).toEqual([{ id: 'u1', email: null }]);
    off();
    expect(cb).toBeNull();
    await src.signOut();
  });

  it('shows "Sign-in could not be checked. Reload." when the sign-in cannot be read', async () => {
    history.replaceState(null, '', '/');
    const root = document.createElement('div');
    document.body.replaceChildren(root);
    const app = new App({ root, backend: null, auth: { current: async () => { throw new Error('x'); }, subscribe: () => () => undefined, signOut: async () => undefined }, storage: null, win: window, now: () => 0 });
    app.start();
    expect(root.textContent).toContain('Loading');
    for (let i = 0; i < 20 && !root.textContent!.includes('Reload'); i++) await new Promise((r) => setTimeout(r, 0));
    expect(root.textContent).toContain('Sign-in could not be checked. Reload.');
    app.stop();
  });
});
