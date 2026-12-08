/**
 * The words for a field a HintWise admin removed (CR-7; AC-93, AC-94). Migration 0002's guards raise this text
 * when the owner tries to put a removed handle, bot name or agent note back, and the page shows the database's
 * refusal unchanged beside the field (src/lib/store.ts `messageFor` keeps a P0001 message as it is). One string in
 * one file: test/m5-schema.test.ts holds the migration's text equal to it.
 */
export const LOCKED_TEXT = 'A HintWise admin removed this, and it cannot be changed until an admin allows a new one.';

/** True when a refusal is the lock's (the page then says which field it was, beside that field). */
export function isLocked(message: string): boolean {
  return message === LOCKED_TEXT;
}
