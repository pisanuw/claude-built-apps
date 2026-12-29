/**
 * AC-88 (the finish files) and AC-89 (the screenshots and the demo animation). The rows in the monorepo's shared
 * lists are checked only where those files exist (R1.1-4): the app's mirror holds share-a-deck/ alone.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(p, 'utf8');
const MONOREPO = fs.existsSync('../platform/supabase.json') && fs.existsSync('../CLAUDE.md');
const LIVE = 'https://share-a-deck.hintwise.org';

describe('AC-88 the finish files', () => {
  it.runIf(MONOREPO)('the root README has a Share-a-Deck row in "Games and toys", and its heading counts the rows', () => {
    const readme = read('../README.md');
    const games = readme.split(/^#{2,3} /m).find((s) => s.startsWith('Games and toys'))!;
    expect(games).toBeDefined();
    const row = games.split('\n').find((l) => l.includes('Share-a-Deck'))!;
    expect(row).toMatch(/^\| \[Share-a-Deck\]\(https:\/\/share-a-deck\.hintwise\.org\/\) \(\[code\]\(\.\/share-a-deck\)\) \| .+\. \|$/);
    // The heading's count is the number of app rows across the audience tables (each row links its live address).
    const rows = readme.split('\n').filter((l) => /^\| \[[^\]]+\]\(https:\/\//.test(l)).length;
    expect(readme.split('\n')[0]).toBe(`# ${rows} apps built by Claude`);
  });

  it.runIf(MONOREPO)('PROJECTS.md has the share-a-deck write-up once, which links the live address', () => {
    const projects = read('../PROJECTS.md');
    const sections = projects.split(/^### /m);
    const own = sections.filter((s) => s.startsWith('[`share-a-deck/`](./share-a-deck)'));
    expect(own).toHaveLength(1);
    expect(own[0]).toContain(`Live: [share-a-deck.hintwise.org](${LIVE}).`);
    expect(own[0]).toMatch(/honest limitation/i);
  });

  it.runIf(MONOREPO)('.github/mirrors.txt lists the app, and the Pisan Labs list has its row', () => {
    expect(read('../.github/mirrors.txt').split('\n')).toContain('share-a-deck share-a-deck');
    const csv = read('../scripts/pisan-labs-repos.csv').split('\n').filter((l) => l.startsWith('share-a-deck,'));
    expect(csv).toHaveLength(1);
    expect(csv[0]).toMatch(new RegExp(`^share-a-deck,share-a-deck,${LIVE},"[^"]+Built with Claude Code\\.",claude-code `));
  });

  it('the draft publicNotes is in docs/ and states one honest limitation', () => {
    const notes = read('docs/public-notes.txt').trim();
    expect(notes.split('\n')).toHaveLength(1);
    expect(notes.match(/One honest limitation: /g)).toHaveLength(1);
    expect(notes).toMatch(/One honest limitation: the kid-safe check is a word list/);
    expect(notes.length).toBeLessThan(800);
  });

  it('the README links only https://share-a-deck.hintwise.org', () => {
    const readme = read('README.md');
    const urls = [...readme.matchAll(/https?:\/\/[^\s)>\]*"'`]+/g)].map((m) => m[0].replace(/[.,;:]+$/, ''));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u.replace(/\/$/, '')).toBe(LIVE);
    expect(readme).not.toMatch(/pisan\.me|netlify\.app|onrender\.com/);
  });

  it('R6.1-3: the README says a signed-in person makes decks from a topic with the allowance, which is on (since 2026-12-24)', () => {
    const readme = read('README.md').replace(/\s+/g, ' ');
    expect(readme).not.toMatch(/switch(es)? on|not switched on|once HintWise/i);
    expect(readme).toContain("Making a deck from a topic needs you to be signed in (HintWise's daily allowance: 10 decks a day and 30 a week) or your own Anthropic key; a pasted list always works.");
  });

  it('the app has its own licence and CI workflow for the mirror', () => {
    expect(read('LICENSE')).toMatch(/^MIT License/);
    const ci = read('.github/workflows/ci.yml');
    for (const step of ['npm ci', 'npm run lint', 'npm run typecheck', 'npm run coverage', 'npm run build']) expect(ci).toContain(step);
  });
});

describe('AC-89 the screenshots and the demo animation', () => {
  const SHOTS = ['home.png', 'phone-round.png', 'classroom.png', 'print-sheet.png'];
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it('docs/screens holds the four screenshots and the demo, each smaller than 1 MB, and nothing else', () => {
    const files = fs.readdirSync('docs/screens').sort();
    expect(files).toEqual([...SHOTS, 'demo.gif'].sort());
    for (const f of files) {
      const size = fs.statSync(`docs/screens/${f}`).size;
      expect(size, f).toBeGreaterThan(10_000);
      expect(size, f).toBeLessThan(1024 * 1024);
    }
  });

  it('each screenshot is a PNG and the demo an animated GIF', () => {
    for (const f of SHOTS) expect(fs.readFileSync(`docs/screens/${f}`).subarray(0, 8).equals(PNG), f).toBe(true);
    const gif = fs.readFileSync('docs/screens/demo.gif');
    expect(gif.subarray(0, 6).toString('latin1')).toBe('GIF89a');
    // More than one frame: count the image descriptors that follow a graphic control extension.
    const frames = gif.toString('latin1').split('\x21\xf9\x04').length - 1;
    expect(frames).toBeGreaterThan(5);
  });

  it('the README names the demo and every screenshot, each with words for a screen reader', () => {
    const readme = read('README.md');
    for (const f of ['demo.gif', ...SHOTS]) expect(readme, f).toMatch(new RegExp(`!\\[[^\\]]{10,}\\]\\(docs/screens/${f.replace('.', '\\.')}\\)`));
  });
});
