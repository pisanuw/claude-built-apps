/**
 * What the app and its README say "Delete my account" removes: the sign-in is kept when another app on the same sign-in
 * service still uses it (the platform's `data-deleted`), so each place says that case too.
 */
import fs from 'node:fs';
import { expect, it } from 'vitest';

it.each([
  ['README.md', 'removes all of that too, and your sign-in unless another app on the same sign-in still uses it (it tells you).'],
  ['src/ui/account.ts', 'Your account stays: "Delete my account" in the account panel removes it too, unless another app on the same sign-in still uses it (it tells you).'],
])('%s says the sign-in goes unless another app on the same sign-in still uses it', (file, sentence) => {
  expect(fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ')).toContain(sentence);
});
