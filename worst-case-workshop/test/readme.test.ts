/**
 * AC-41: the README is written for a player or a teacher. Its headings are the six the criterion names, in order; "What
 * is stored and where" carries every row of SPEC section 5's "Personal data" table word for word, from the same
 * `src/ui/privacy.ts` the About page shows (CR-1 and CR-2 included); the honest limit says the counts are for this one
 * version of quicksort; and nothing in it is setup or command-line text.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRIVACY_M1, PRIVACY_M5 } from '../src/ui/privacy';

const readme = fs.readFileSync('README.md', 'utf8');
/** The text with its line breaks and runs of spaces made single spaces, as a reader sees it. */
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const section = (title: string): string => {
  const start = readme.indexOf(`\n## ${title}\n`);
  expect(start, title).toBeGreaterThan(0);
  const next = readme.indexOf('\n## ', start + 4);
  return readme.slice(start, next === -1 ? undefined : next);
};

describe('AC-41 the README', () => {
  it('has the six headings of the criterion, in order, and no other', () => {
    expect([...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1])).toEqual([
      'What it is',
      'How to play',
      'For a class',
      'What is stored and where',
      'Delete your data',
      'One honest limit',
    ]);
    expect(readme.startsWith('# Worst Case Workshop\n')).toBe(true);
    expect(readme).toContain('https://worst-case-workshop.hintwise.org');
  });

  it('"What is stored and where" holds every row of section 5 under its name, in the words of src/ui/privacy.ts', () => {
    const text = flat(section('What is stored and where'));
    const rows = [...PRIVACY_M1, ...PRIVACY_M5];
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(text).toContain(flat(`**${row.name}.** ${row.sentences.join(' ')}`));
    // The sentences CR-1 and CR-2 replaced are gone from the README and from the page's words.
    for (const old of ['They stay in this browser', 'no download from HintWise holds them', 'not sent to it or to anyone']) {
      expect(readme).not.toContain(old);
      expect(fs.readFileSync('src/ui/privacy.ts', 'utf8')).not.toContain(old);
    }
  });

  it('the honest limit: the counts are for this one version of quicksort, and other versions count differently', () => {
    const text = flat(section('One honest limit'));
    expect(text).toMatch(/The counts are for this one version of quicksort/);
    expect(text).toMatch(/Other versions count differently\./);
  });

  it('is for a player or a teacher: no setup, install or command-line text', () => {
    expect(readme).not.toMatch(/```|`[^`]*`|\bnpm\b|\bnpx\b|\bnode\b|\bgit\b|localhost|\$ |install|\.env|vite|vitest|playwright|TypeScript|Supabase Postgres/i);
    expect(flat(section('For a class'))).toMatch(/Watch the adversary/);
    expect(flat(section('How to play'))).toMatch(/Swap two cards/);
  });
});
