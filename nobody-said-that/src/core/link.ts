/**
 * A made notebook as a link (AC-27, AC-29): `<address>/#/p/` and the base64url of the UTF-8 JSON
 * `{"v":1,"s":<start words>,"l":[<lines>]}`. The link is the only copy: nothing is stored on a server (section 5).
 * Reading a link checks everything AC-29 lists before anything is drawn, and its size before it is decoded.
 */
import { APP_URL } from './messages';
import { generate, sameWords, wordsOf } from './model';
import { lineProblem, MAX_LINES, MIN_LINES, normaliseLine } from './notebook';
import { fewest } from './solver';

/** The most characters after `#/p/`. */
export const MAX_CODE = 8000;

/** The route of a made notebook, without the address. */
export const LINK_ROUTE = '#/p/';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The bytes of a base64url text without padding, or null when it is not one. */
function fromBase64Url(code: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(code) || code.length % 4 === 1) return null;
  const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (code.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // Only the one canonical spelling of these bytes is a link (no stray bits in the last character).
  return toBase64Url(bytes) === code ? bytes : null;
}

/** The part after `#/p/` for a notebook and its start words. */
export function encodeNotebook(start: string, lines: readonly string[]): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, s: start, l: lines })));
}

/** The whole link (AC-27). */
export const linkFor = (start: string, lines: readonly string[]) => `${APP_URL}/${LINK_ROUTE}${encodeNotebook(start, lines)}`;

/** A link that can be played: its normalised lines, its start words and the fewest lines to cross out. */
export interface Made {
  start: string;
  lines: string[];
  best: number;
}

/** AC-29: the notebook a link holds, or null when the link is broken. */
export function decodeNotebook(code: string): Made | null {
  if (code.length === 0 || code.length > MAX_CODE) return null;
  const bytes = fromBase64Url(code);
  if (!bytes) return null;
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const keys = Object.keys(data).sort();
  if (keys.join(',') !== 'l,s,v') return null;
  const { v, s, l } = data as { v: unknown; s: unknown; l: unknown };
  if (v !== 1 || typeof s !== 'string' || !Array.isArray(l)) return null;
  if (l.length < MIN_LINES || l.length > MAX_LINES || !l.every((x): x is string => typeof x === 'string')) return null;
  const lines = l.map(normaliseLine);
  if (lines.some((line) => line === '' || lineProblem(line) !== null)) return null;
  // The start words: exactly two words, under the same rules (no final period), the first two of one of the lines.
  const start = normaliseLine(s);
  if (!/^[\p{L}\p{M}\p{Nd}'-]+ [\p{L}\p{M}\p{Nd}'-]+$/u.test(start)) return null;
  const startWords = start.split(' ');
  if (!lines.some((line) => sameWords(wordsOf(line).slice(0, 2), startWords))) return null;
  // Its sentence is no line, ends with a period, and can be solved within 4.
  const said = generate(lines, start);
  if (said.ending !== 'period' || lines.some((line) => sameWords(wordsOf(line), said.words))) return null;
  const { best } = fewest(lines, start);
  if (best === 'more than 4') return null;
  return { start, lines, best };
}
