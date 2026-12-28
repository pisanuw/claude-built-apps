/**
 * Milestone 5: N-m4-1 (D-69). For about a minute after a failed renewal the sign-in library does not try again, so a
 * press of "Try again" fails even once the connection is back; every failure sentence of a call made signed in says so,
 * and the sentences of failures that are not about the connection do not.
 */
import { describe, expect, it } from 'vitest';
import { DELETE_FAILED, EXPORT_FAILED, LOAD_FAILED, SAVE_FAILED } from '../src/ui/account';
import { ADMIN_CHECKING, ADMIN_FAILED, ADMIN_ONLY, SIGN_IN_FIRST } from '../src/ui/admin';
import { BACK_ONLINE } from '../src/ui/words';

describe('N-m4-1 the wording of a failure just after the connection comes back', () => {
  it('every failure of a signed-in call says the connection, then that it can take a minute once back online', () => {
    for (const s of [SAVE_FAILED, LOAD_FAILED, DELETE_FAILED, EXPORT_FAILED, ADMIN_FAILED]) {
      expect(s).toMatch(/check your connection and try again\. /i);
      expect(s.endsWith(` ${BACK_ONLINE}`)).toBe(true);
    }
    expect(BACK_ONLINE).toBe('If you have just come back online, it can take a minute to work again.');
  });

  it('the nearest sentences that are not failures of the connection say nothing of it', () => {
    for (const s of [ADMIN_ONLY, SIGN_IN_FIRST, ADMIN_CHECKING]) expect(s).not.toContain(BACK_ONLINE);
  });
});
