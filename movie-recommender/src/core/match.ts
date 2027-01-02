/**
 * How an imported name is compared with a TMDB result (AC-43): case, accents and punctuation ignored. Used by the
 * page to match, and by the function to put the results with the same name first before it keeps five (AC-51).
 * Linear in the length of the name; no pattern that can backtrack.
 */

/** The name as it is compared: accents taken off (NFKD, combining marks dropped), lower case, punctuation and spacing
 * reduced to single spaces. Letters and digits of every script are kept. */
export function normName(s: string): string {
  const bare = s.normalize('NFKD').toLowerCase();
  let out = '';
  let space = false;
  for (const ch of bare) {
    if (/\p{M}/u.test(ch)) continue;
    if (/[\p{L}\p{N}]/u.test(ch)) {
      if (space && out) out += ' ';
      out += ch;
      space = false;
    } else space = true;
  }
  return out;
}

/** A result with a name and an original name. */
export interface Named {
  name: string;
  originalName: string;
}

/** True when the result's name or original name is the same as `query`, case, accents and punctuation ignored. */
export function sameName(query: string, r: Named): boolean {
  const q = normName(query);
  return q.length > 0 && (normName(r.name) === q || normName(r.originalName) === q);
}

/** The results with the same name as `query`, in their order. */
export function exactMatches<T extends Named>(query: string, results: readonly T[]): T[] {
  const q = normName(query);
  if (!q) return [];
  return results.filter((r) => normName(r.name) === q || normName(r.originalName) === q);
}
