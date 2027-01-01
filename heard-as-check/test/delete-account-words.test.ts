/**
 * What the app and its documents say a deletion of the account reaches: every HintWise app but the five the platform's
 * delete-account function does not reach yet (src/lib/account.ts, DELETED_MESSAGE).
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { WHAT_WE_KEEP } from '../src/ui/account';

const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const flat = (f: string) => fs.readFileSync(f, 'utf8').replace(/\s+/g, ' ');

/** The places that make the claim in the app's own words. */
const PLACES = ['src/about.ts', 'README.md'];

it('no sentence says a deletion reaches every HintWise app without naming the five it does not reach', () => {
  const claimed: string[] = [];
  for (const f of [...walk('src').filter((x) => /\.(ts|md|txt|json|html)$/.test(x)), ...PLACES.filter((x) => x.endsWith('.md'))]) {
    for (const m of flat(f).matchAll(/every HintWise app(.{0,60})/g)) {
      claimed.push(f);
      expect(m[1], f).toMatch(/^,? but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe/);
    }
  }
  expect(claimed).toEqual(expect.arrayContaining(['src/lib/account.ts', ...PLACES]));
  for (const f of PLACES) expect(flat(f), f).toContain('It does not reach those five: if you used any of them, delete what you made there, or email support@hintwise.org.');
});

/** The sign-in is kept when another app on the same sign-in service still uses it (`data-deleted`), so each place says that case too. */
it('says the sign-in goes unless another app on the same sign-in still uses it', () => {
  const sentence = 'deletes your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, and your sign-in unless another app on the same sign-in still uses it (it tells you).';
  for (const f of PLACES) expect(flat(f), f).toContain(sentence);
  expect(WHAT_WE_KEEP.join(' ')).toContain('“Delete my account” in the account menu deletes all of that too, and your sign-in unless another app on the same sign-in still uses it (it tells you).');
});
