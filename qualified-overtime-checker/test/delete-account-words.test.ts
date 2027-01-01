/**
 * What the app and its README say "Delete my account" removes: the sign-in is kept when another app on the same sign-in
 * service still uses it (the platform's `data-deleted`), so each place says that case too.
 */
import fs from 'node:fs';
import { expect, it } from 'vitest';

it.each([
  ['README.md', 'removes everything in your account, and your sign-in unless another app on the same sign-in still uses it (it tells you).'],
])('%s says the sign-in goes unless another app on the same sign-in still uses it', (file, sentence) => {
  expect(fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ')).toContain(sentence);
});
