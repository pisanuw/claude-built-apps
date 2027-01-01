/**
 * What the app and its README say "Delete my account" removes: the sign-in is kept when another app on the same sign-in
 * service still uses it (the platform's `data-deleted`), so each place says that case too.
 */
import fs from 'node:fs';
import { expect, it } from 'vitest';

it.each([
  ['README.md', 'until you delete your account; if another app on the same sign-in still uses your sign-in, they stay with it, and the page tells you.'],
  ['README.md', 'Deleting your account removes your sign-in too, unless another app on the same sign-in still uses it (it tells you).'],
  ['src/ui/about.ts', 'until you delete your account with "Delete my account"; if another app on the same sign-in still uses your sign-in, they stay with it, and the page tells you.'],
])('%s says the sign-in goes unless another app on the same sign-in still uses it', (file, sentence) => {
  expect(fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ')).toContain(sentence);
});
