/**
 * A title item (SPEC.md section 5, Rules): the `/api/titles` item as AC-17 maps it, and the bounds the database
 * functions check. The `/api` function's mapping (src/server/tmdb.ts) brings every TMDB value inside them; the
 * database refuses anything outside them as `bad_input` and cuts nothing (S3-1).
 */
export type Media = 'movie' | 'tv';

export interface TitleItem {
  media: Media;
  id: number;
  name: string;
  originalName: string;
  year: number | null;
  poster: string | null;
  language: string | null;
  genreIds: number[];
  voteCount: number;
}

export const MAX_NAME = 300;
export const MAX_GENRES = 10;
export const MIN_YEAR = 1870;
export const MAX_YEAR = 2100;
export const MAX_INT = 2147483647;
export const POSTER = /^\/[A-Za-z0-9_-]+\.(jpg|png)$/;
export const MAX_POSTER = 100;
export const LANGUAGE = /^[a-z]{2}$/;

export const isMedia = (v: unknown): v is Media => v === 'movie' || v === 'tv';

/** True for a whole number from min to max. */
export const intIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** The fields a title item holds, and nothing else (AC-17). */
export const TITLE_FIELDS = ['media', 'id', 'name', 'originalName', 'year', 'poster', 'language', 'genreIds', 'voteCount'] as const;

/** The same check as the database's _valid_title, for tests and for the page's own guard. */
export function validTitle(t: TitleItem): boolean {
  const len = (s: unknown) => (typeof s === 'string' ? Array.from(s).length : -1);
  return (
    isMedia(t.media) &&
    intIn(t.id, 1, MAX_INT) &&
    len(t.name) >= 1 && len(t.name) <= MAX_NAME &&
    len(t.originalName) >= 1 && len(t.originalName) <= MAX_NAME &&
    (t.year === null || intIn(t.year, MIN_YEAR, MAX_YEAR)) &&
    (t.poster === null || (typeof t.poster === 'string' && t.poster.length <= MAX_POSTER && POSTER.test(t.poster))) &&
    (t.language === null || (typeof t.language === 'string' && LANGUAGE.test(t.language))) &&
    Array.isArray(t.genreIds) && t.genreIds.length <= MAX_GENRES && t.genreIds.every((g) => intIn(g, 1, MAX_INT)) &&
    intIn(t.voteCount, 0, MAX_INT)
  );
}
