/**
 * A class member's request to `/api/answers` (AC-70): the fields a class adds to a first answer (AC-15) or to a World 4
 * submission (AC-67), and the class's reply. The page sends the class code and the member hash (SHA-256 of the device
 * id and the class code, made in the browser) with the answer, and `class_only: true` when the answer is not one it
 * would post for everyone (a level this device answered before, or a World 4 result that beats only the best recorded
 * in the class). The function records it for the class with `record_class_answer` and answers the class's histogram,
 * scored by the server from the breaks as everyone's is (AC-19, AC-20).
 *
 * A class answer is pending on the page until it is recorded or refused for good (S3-2): `class_recorded` is true for
 * `ok` (also with `added` false, an answer already stored), and false with `class_code` for `busy`, `full`, `limit` or
 * `not_member` (the member was removed, or the class deleted). For World 4, `added` false is `same` (D-154).
 */

/** The code of section 5: 8 characters from the 31-letter alphabet (no 0, 1, i, l or o). */
export const CLASS_CODE = /^[23456789abcdefghjkmnpqrstuvwxyz]{8}$/;
const HASH = /^[0-9a-f]{64}$/;

/** The field names a class adds (test/rules.test.ts counts them in AC-63's largest body). */
export const CLASS_FIELDS = ['class_code', 'member_hash'] as const;
export const CLASS_ONLY = 'class_only';

export interface ClassPart {
  readonly code: string;
  readonly member: string;
  /** Only the class record is made: the answer is not posted for everyone. */
  readonly only: boolean;
}

export type ClassCode = 'busy' | 'full' | 'limit' | 'not_member' | 'same';

/** What a class store answers to a class answer: `record_class_answer`'s contract. */
export type RecordClassResult = { readonly ok: true; readonly added: boolean } | { readonly ok: false; readonly error: string };

/**
 * Splits a body's sorted field names into the base kind's and the class's. Returns the class part (or null when the body
 * names no class field), or an error code: `fields` for a class field without the other, or `class_only` without the
 * class; `bad_class` for a code of the wrong form; `bad_member` for a hash that is not 64 hexadecimal characters.
 */
export function classPartOf(raw: Record<string, unknown>, fields: readonly string[]): { part: ClassPart | null; rest: string[] } | { error: string } {
  const has = (f: string) => fields.includes(f);
  const named = CLASS_FIELDS.filter(has).length;
  const rest = fields.filter((f) => !(CLASS_FIELDS as readonly string[]).includes(f) && f !== CLASS_ONLY);
  if (named === 0) return has(CLASS_ONLY) ? { error: 'fields' } : { part: null, rest };
  if (named !== CLASS_FIELDS.length) return { error: 'fields' };
  if (has(CLASS_ONLY) && raw[CLASS_ONLY] !== true) return { error: 'fields' };
  const code = raw.class_code;
  const member = raw.member_hash;
  if (typeof code !== 'string' || !CLASS_CODE.test(code)) return { error: 'bad_class' };
  if (typeof member !== 'string' || !HASH.test(member)) return { error: 'bad_member' };
  return { part: { code, member, only: raw[CLASS_ONLY] === true }, rest };
}

/**
 * `class_recorded` and `class_code` from the class store's answer; null for `bad_input` (the function's 400). For a
 * World 4 submission (`set`), an answer the class already holds is `same`, not recorded: the database keeps the steps
 * first sent, so the new steps are not stored (D-135 and D-154). A level's first answer stays S3-2's: recorded.
 */
export function classOutcome(rec: RecordClassResult, set = false): { recorded: boolean; code?: ClassCode } | null | 'unknown' {
  if (rec.ok) return set && !rec.added ? { recorded: false, code: 'same' } : { recorded: true };
  if (rec.error === 'busy' || rec.error === 'full' || rec.error === 'limit' || rec.error === 'not_member') return { recorded: false, code: rec.error };
  if (rec.error === 'bad_input') return null;
  return 'unknown';
}
