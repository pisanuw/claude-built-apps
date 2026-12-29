/**
 * Milestone 6's words: the README is for a player or a teacher (AC-50) and PROJECTS.md has the app's write-up; and the
 * challenge asks the friend to match the best drift there is, which nothing can beat (Manager's note on milestone 5).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { challengeText, HOME } from '../src/core/share';
import { MONOREPO } from './monorepo';

const readme = readFileSync('README.md', 'utf8');
const section = (heading: string) => {
  const start = readme.indexOf(`\n## ${heading}\n`);
  expect(start, heading).toBeGreaterThan(0);
  const end = readme.indexOf('\n## ', start + 4);
  return readme.slice(start, end < 0 ? undefined : end).replace(/\s+/g, ' ');
};

describe('AC-50 the README for a player or a teacher, and the PROJECTS.md write-up', () => {
  it('says what it is, how to play, how to show it in class, what is stored, how to delete it, and one honest limit', () => {
    expect(readme.split('\n## ')[0]).toMatch(/Two coin games that each lose chips/);
    expect(readme).toContain('https://two-losing-games.hintwise.org');
    expect(section('How to play')).toMatch(/Play game A.*Play game B.*Run/);
    expect(section('Showing it in class')).toMatch(/Why does that work\?/);
    expect(section('Showing it in class')).toMatch(/Copy link to this pattern/);
    expect(section('What is stored')).toMatch(/localStorage/);
    expect(section('What is stored')).toContain('When you sign in, the page asks before adding the patterns in this browser to your account.');
    expect(section('How to delete it')).toMatch(/Delete my data in this app.*Delete my account.*Clear the patterns on this device/);
    expect(section('One honest limit')).toContain("The winning effect exists only because game B's odds depend on your chips.");
  });

  it('names no pattern of the answers beyond the first suggestion, and no odds of game B (S2-6)', () => {
    const forPlayers = readme.slice(0, readme.indexOf('\n## For developers'));
    expect(forPlayers).not.toMatch(/multiple of 3|(?<![\d.])9\.5%|74\.5%/);
    expect(forPlayers).not.toMatch(/\bABABB\b|\bAABAB\b|\bAABBAB\b/);
  });

  it.skipIf(!MONOREPO)('PROJECTS.md has the write-up, with the live address and the honest limit', () => {
    const projects = readFileSync('../PROJECTS.md', 'utf8');
    const start = projects.indexOf('### [`two-losing-games/`](./two-losing-games)');
    expect(start).toBeGreaterThan(0);
    const text = projects.slice(start).replace(/\s+/g, ' ');
    expect(text).toContain('Live: [two-losing-games.hintwise.org](https://two-losing-games.hintwise.org/).');
    expect(text).toMatch(/exists only because game B's odds depend on your chips/);
    expect(text).toMatch(/the page asks that person/);
  });
});

describe("the challenge at the best drift there is (Manager's note on milestone 5)", () => {
  it('the named case: ABABB (+65.2, G6) asks "Can you match it?"', () => {
    expect(challengeText(['ABB', 'ABABB'])).toBe(`Two games that each lose chips when played alone. I mixed them and my chips climb by +65.2 per 1,000 turns, exactly. Can you match it? ${HOME}`);
  });

  it('the nearest case: below the best (ABB, +57.4) it still asks "Can you beat that?"; another form: a rotation and a repeat of the best match too', () => {
    expect(challengeText(['ABB'])).toContain('+57.4 per 1,000 turns, exactly. Can you beat that?');
    expect(challengeText(['BABAB'])).toContain('Can you match it?');
    expect(challengeText(['ABABBABABB'])).toContain('Can you match it?');
  });
});
