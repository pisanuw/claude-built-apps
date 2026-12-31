/**
 * AC-79, the finish files. Inside the app's folder: the README for a player or an instructor, LICENSE and the
 * mirror's CI workflow. The rows in the monorepo's shared lists (`.github/mirrors.txt`, `scripts/pisan-labs-repos.csv`,
 * the root README's table and the PROJECTS.md section) are added at launch, outside this folder, by the conductor
 * (DECISIONS.md D-178): they are read only in the monorepo, and from the first of them to be added, all four must be
 * there and well formed. The app's mirror holds line-break/ alone.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../.github/mirrors.txt');
const LIVE = 'https://line-break.hintwise.org';
const flat = (t: string) => t.replace(/\s+/g, ' ');

describe('AC-79: the README, for a player or an instructor', () => {
  const readme = read('README.md');
  const text = flat(readme);
  const section = (title: string) => readme.split(/^## /m).find((s) => s.startsWith(title)) ?? '';

  it('says what the game is and where to play it, with no sign-up', () => {
    expect(readme.split('\n')[0]).toBe('# Line Break');
    expect(text).toContain('A typesetting puzzle.');
    expect(text).toContain(`Play it at [line-break.hintwise.org](${LIVE}).`);
    expect(text).toMatch(/nothing to sign up for/);
  });

  it('says how to play: tap, drag, keyboard, Undo, Clear, Set it, and the four worlds', () => {
    const how = flat(section('How to play'));
    for (const w of ['Tap (or click) the word that should end a line', 'dragging the small marker', 'With a keyboard:', '"Undo"', '"Clear"', '"Set it"', 'Monospace', 'Badness', 'Penalties', 'Write the rule']) expect(how, w).toContain(w);
  });

  it('explains the class link for an instructor: no student accounts, nicknames, the table, deleting a class', () => {
    const cls = flat(section('For instructors: a class link'));
    for (const w of ['"Make class link"', `${LIVE}/#/class/<code>`, 'Students need no account.', 'made-up nickname', '"Join"', 'Download CSV', 'remove a member', 'That class is not here.']) expect(cls, w).toContain(w);
  });

  it('says what is stored, by whom it is handled, and how to download, delete and delete the account', () => {
    const stored = flat(section('What is stored'));
    for (const w of ['In your browser:', 'Your first answer to each level', 'cannot be picked out to delete', 'without cookies', 'Signing in is optional.', 'Netlify', 'Cloudflare', 'Supabase', 'Resend', 'Google', '"Download my data"', '"Delete my data"', '"Delete my account"', '"Clear it"']) expect(stored, w).toContain(w);
  });

  it('R7.1-1: its personal-data sentences are the code’s: what "Clear it" keeps, what the file holds, what deleting the account leaves', async () => {
    const { STORED } = await import('../src/ui/about');
    const stored = flat(section('What is stored'));
    // "Clear it" and "Delete my data" keep the class note and the sound choice (D-155; About's classNote and sound).
    const browser = stored.slice(stored.indexOf('In your browser:'), stored.indexOf('Your first answer'));
    expect(browser).toContain('They keep your class and your sound choice: "Leave class" at the top of the page removes the class');
    expect(browser).not.toMatch(/It stays until you press "Clear it"/);
    expect(STORED.classNote).toContain('“Clear it” and “Delete my data” on Your progress leave it');
    expect(STORED.sound).toContain('until this site’s data is cleared');
    // The file is export_my_data's answer with the email and name: a student's class is not in it (section 5).
    expect(stored).not.toMatch(/everything the game keeps about you/);
    expect(stored).toContain('A class you joined as a student is left out of it');
    expect(STORED.export).toContain('A class you joined as a student is left out of it');
    // A membership is not tied to an account; the platform may keep the sign-in (data-deleted).
    expect(stored).not.toMatch(/everything Line Break keeps for you/);
    expect(stored).toContain('A class you joined as a student stays: press "Leave class" first, because the deletion signs you out, which forgets the class on this browser, and then only the instructor can remove you.');
    expect(stored).toContain('If another app on the same sign-in service still uses that sign-in, it is kept and the page says so.');
    expect(STORED.members).toContain('your own “Delete my data” and “Delete my account” leave it');
    expect(STORED.record).toContain('keeps the sign-in itself, and says so');
    // The device id is renewed by Clear it, Delete my data, a sign-out and another person's sign-in (R7.2-1).
    expect(STORED.device).toContain('“Clear it” and “Delete my data” on Your progress, a sign-out and another person signing in here replace it with a new one too.');
  });

  it('states one honest limitation under its own heading', () => {
    expect(readme.match(/^## One honest limitation$/gm)).toHaveLength(1);
    expect(flat(section('One honest limitation'))).toMatch(/fixed: once you have found the best setting of a level, it stays found/);
  });

  it('documents the rule language: p, what is allowed, what is refused, and the limits the code sets', async () => {
    const { STEP_LIMIT, MAX_CALL_DEPTH, MAX_ARRAY_ELEMENTS, BACKSTOP_MS } = await import('../src/rules/limits');
    const lang = flat(section('World 4: the rule language'));
    for (const w of ['function breakLines(p)', '`p.n`', '`p.width`', '`p.line(i, j)`', '`p.join(before, after)`', '`Math.floor`', '`eval`', '`__proto__`']) expect(lang, w).toContain(w);
    expect(lang).toContain(`${STEP_LIMIT.toLocaleString('en-US')} steps`);
    expect(lang).toContain(`nested at most ${MAX_CALL_DEPTH.toLocaleString('en-US')} deep`);
    expect(lang).toContain(`${MAX_ARRAY_ELEMENTS.toLocaleString('en-US')} array elements`);
    expect(lang).toContain(`more than ${BACKSTOP_MS / 1000} seconds`);
  });

  it('names the licences of the code, the fonts, the patterns and the texts', () => {
    const lic = flat(section('Licences'));
    for (const w of ['MIT', 'SIL Open Font License 1.1', 'public/licences/', 'hyphenation-patterns.txt', 'public domain', 'acorn']) expect(lic, w).toContain(w);
    for (const f of fs.readdirSync('public/licences')) expect(lic, f).toContain(f.startsWith('IBM') ? 'public/licences/' : f);
  });

  it('links only the hintwise.org address, never the old or the host\'s', () => {
    const urls = [...readme.matchAll(/https?:\/\/[^\s)>\]*"'`]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ''));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u.startsWith(LIVE), u).toBe(true);
    expect(readme).not.toMatch(/pisan\.me|netlify\.app|onrender\.com/);
  });
});

describe('AC-79: the app\'s own licence and CI workflow, for its mirror', () => {
  it('LICENSE is the MIT licence, the root one byte for byte where the monorepo is', () => {
    expect(read('LICENSE')).toMatch(/^MIT License\n/);
    if (MONOREPO) expect(read('LICENSE')).toBe(read('../LICENSE'));
  });

  it('.github/workflows/ci.yml runs the gates and the level compiler\'s check', () => {
    const ci = read('.github/workflows/ci.yml');
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'node scripts/compile-levels.mjs --check', 'npm run coverage', 'npm run build']) expect(ci).toContain(`- run: ${step}`);
    expect(ci).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:/m);
  });
});

describe('AC-79: the monorepo\'s shared lists (added at launch)', () => {
  const rows = MONOREPO
    ? {
        mirrors: read('../.github/mirrors.txt').split('\n').includes('line-break line-break'),
        csv: read('../scripts/pisan-labs-repos.csv').split('\n').filter((l) => l.startsWith('line-break,')),
        readme: read('../README.md').split('\n').filter((l) => l.includes(`](${LIVE}/)`)),
        projects: read('../PROJECTS.md').split(/^### /m).filter((s) => s.startsWith('[`line-break/`](./line-break)')),
      }
    : null;
  const launched = !!rows && (rows.mirrors || rows.csv.length > 0 || rows.readme.length > 0 || rows.projects.length > 0);

  it.runIf(launched)('mirrors.txt, the Pisan Labs row, the root README row and the PROJECTS.md section are all there, once each', () => {
    const r = rows!;
    expect(r.mirrors).toBe(true);
    expect(r.csv).toHaveLength(1);
    expect(r.csv[0]).toMatch(new RegExp(`^line-break,line-break,${LIVE},"[^"]+ Built with Claude Code\\.",(\\S+ )*claude-code( \\S+)*$`));
    expect(r.readme).toHaveLength(1);
    expect(r.readme[0]).toMatch(/^\| \[Line Break\]\(https:\/\/line-break\.hintwise\.org\/\) \(\[code\]\(\.\/line-break\)\) \| .+\. \|$/);
    expect(r.projects).toHaveLength(1);
    expect(r.projects[0]).toContain(`Live: [line-break.hintwise.org](${LIVE}).`);
    expect(r.projects[0]).toMatch(/honest limitation/i);
  });
});
