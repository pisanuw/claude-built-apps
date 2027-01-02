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

/** The decades a person may pick (AC-27): the 1950s to the 2020s; the 1990s by default. */
export const DECADES = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020] as const;
export type Decade = (typeof DECADES)[number];
export const DEFAULT_DECADE: Decade = 1990;

/** The grid's fixed list of original languages (AC-28), by ISO 639-1 code, with the name shown. */
export const GRID_LANGUAGES: readonly (readonly [code: string, name: string])[] = [
  ['en', 'English'], ['fr', 'French'], ['es', 'Spanish'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'],
  ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese (Mandarin)'], ['cn', 'Cantonese'], ['hi', 'Hindi'], ['sv', 'Swedish'],
  ['da', 'Danish'], ['no', 'Norwegian'], ['nl', 'Dutch'], ['ru', 'Russian'], ['tr', 'Turkish'], ['pl', 'Polish'],
  ['fa', 'Persian'], ['ar', 'Arabic'], ['th', 'Thai'],
];
export const isGridLanguage = (v: unknown): v is string => typeof v === 'string' && GRID_LANGUAGES.some(([c]) => c === v);

/** The most ids one `/api/details` call takes (AC-36). */
export const MAX_DETAIL_IDS = 20;

/** A title's details (AC-52): running time, directors (films) or creators (series), first 5 cast, TMDB's recommendations. */
export interface Details {
  runtime: number | null;
  makers: number[];
  cast: number[];
  recs: number[];
}
export const MAX_MAKERS = 10;
export const MAX_CAST = 5;
export const MAX_RECS = 20;
export const MAX_RUNTIME = 100000;

/** A title from `/api/details` (M4): the listing fields and, when TMDB gave them, the details. */
export interface DetailItem extends TitleItem {
  details: Details | null;
}

/** The same check as the database's _valid_details. */
export function validDetails(d: Details): boolean {
  const ids = (a: unknown, max: number) => Array.isArray(a) && a.length <= max && a.every((g) => intIn(g, 1, MAX_INT)) && new Set(a).size === a.length;
  return (d.runtime === null || intIn(d.runtime, 0, MAX_RUNTIME)) && ids(d.makers, MAX_MAKERS) && ids(d.cast, MAX_CAST) && ids(d.recs, MAX_RECS);
}

/** The pages of TMDB's most-voted list "New for both" stores (AC-52): 25 pages of 20, the 500 most-voted titles. */
export const TOP_PAGES = 25;

/** The most names one `/api/search` call takes, all of one kind (AC-51). */
export const MAX_SEARCH_NAMES = 20;
