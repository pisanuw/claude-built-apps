// AC-39: the README is written for a player or a teacher, and what it says about data matches the code.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HOLES } from '../src/core/course';
import { STORAGE_KEY } from '../src/core/progress';

const readme = readFileSync('README.md', 'utf8');
const section = (title: string) => {
  const start = readme.indexOf(`\n## ${title}\n`);
  expect(start, title).toBeGreaterThan(0);
  const rest = readme.slice(start + title.length + 5);
  const end = rest.indexOf('\n## ');
  return end === -1 ? rest : rest.slice(0, end);
};

describe('the README (AC-39)', () => {
  it('has the five headings, in order, and says the game is free', () => {
    const headings = [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual(['What it is', 'How to play', 'What is stored', 'Delete your progress', 'One honest limit']);
    expect(readme).toMatch(/^# Sorting Network Golf$/m);
    expect(readme.slice(0, readme.indexOf('\n## '))).toMatch(/It is free/);
    expect(readme).toContain('https://sorting-network-golf.hintwise.org');
  });

  it('has nothing about npm or the command line', () => {
    expect(readme).not.toMatch(/\bnpm\b|\bnpx\b|command line|command-line|terminal|\bnode\b|git clone|localhost|vite|playwright|vitest/i);
  });

  it('"What is stored": the device, the card link, and HintWise\'s own analytics with every fact the criterion names', () => {
    const s = section('What is stored');
    expect(s).toMatch(/kept in this browser's own storage, on this device/);
    expect(s).toMatch(/Neither is sent anywhere/);
    expect(s).toMatch(/part after the `#`, which browsers do not send to the server/);
    expect(s).toMatch(/out of your hands/);
    for (const fact of [
      'four game events',
      "HintWise's own analytics, at `auth.hintwise.org` (Supabase)",
      'There is no cookie',
      'a hash that changes daily',
      'no IP address is kept',
      'as totals',
      'the path of the page',
      'how many seconds the page was on screen',
      'the host of a link to another site that you click',
      'up to three script errors',
      'quoted text, email addresses and long numbers taken out',
      'the host of the site that linked you to the page',
      'a phone, a tablet or a computer',
      'never a network',
      '`card_opened` counts openings, not people',
      '`hole_solved` and `hole_par` count devices: once for each hole until "Reset all progress"',
    ])
      expect(s, fact).toContain(fact);
  });

  it('names exactly the events the code sends, each with the one number it carries', () => {
    const code = readFileSync('src/ui/events.ts', 'utf8');
    const sent = [...code.matchAll(/name: '([a-z_]+)'; readonly props: \{ readonly (\w+): number \}/g)].map((m) => [m[1], m[2]]);
    expect(sent.map(([n]) => n)).toEqual(['hole_solved', 'hole_par', 'card_copied', 'card_opened']);
    const s = section('What is stored');
    const listed = [...s.matchAll(/^- `([a-z_]+)`, with the (?:hole's number of wires|number of holes)/gm)].map((m) => m[1]);
    expect(listed).toEqual(sent.map(([n]) => n));
    for (const [name, prop] of sent) {
      const line = s.split('\n').find((l) => l.startsWith(`- \`${name}\``)) as string;
      expect(line, name).toContain(prop === 'wires' ? "the hole's number of wires" : 'the number of holes');
    }
    // The page itself keeps one key of its own, and the theme switch's: nothing else is stored.
    const app = readFileSync('src/ui/app.ts', 'utf8') + readFileSync('src/core/progress.ts', 'utf8');
    expect(STORAGE_KEY).toBe('sng.progress.v1');
    expect([...app.matchAll(/\.setItem\(([^,]+),/g)].map((m) => m[1])).toEqual(['STORAGE_KEY']);
  });

  it('"Delete your progress": Reset, clearing the site\'s data, and the limits of a sent link and of two tabs', () => {
    const s = section('Delete your progress');
    expect(s).toContain('"Reset all progress", under the scorecard, asks first');
    expect(s).toContain('in every open tab of the game');
    expect(s).toContain("Clearing this site's data in your browser deletes it too");
    expect(s).toContain('A card link you have already sent stays with whoever has it');
    expect(s).toContain('the later change to that hole is the one kept; your best on it is kept either way');
  });

  it('"One honest limit": the pars of 7 and 8 wires are cited, and a card does not show you found the networks', () => {
    const s = section('One honest limit');
    const par = (wires: number) => HOLES.find((h) => h.wires === wires)?.par;
    expect(s).toContain(`The pars for 7 and 8 wires (${par(7)} and ${par(8)}) are others' proofs`);
    expect(s).toContain('not proved again here');
    expect(s).toContain('published');
    expect(s).toContain('not that you found them yourself');
  });
});
