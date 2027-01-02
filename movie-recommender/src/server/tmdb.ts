/**
 * TMDB, as the function reaches it (SPEC.md section 5, "Reading files and TMDB"; AC-17, AC-18). Only this module
 * sees the read token, and only in the Authorization header of a request to api.themoviedb.org: it is never logged,
 * never put in an answer, and an error from TMDB is reduced to one of three words (`missing`, `refused`,
 * `unreachable`), never TMDB's own reply.
 *
 * The mapping (S3-1) brings every value inside the bounds of a title item (src/core/title.ts): names cut to 300
 * characters (whole characters, not halves of one), genre lists to 10, null for a year, language or poster of another
 * shape, and a result with no name in either field left out. The database functions then never see a value they
 * would refuse.
 */
import { exactMatches } from '../core/match';
import { DECADES as PICKABLE, intIn, LANGUAGE, MAX_CAST, MAX_GENRES, MAX_INT, MAX_MAKERS, MAX_NAME, MAX_POSTER, MAX_RECS, MAX_RUNTIME, MAX_YEAR, MIN_YEAR, POSTER, TOP_PAGES, type DetailItem, type Details, type Media, type TitleItem } from '../core/title';

export const TMDB_API = 'https://api.themoviedb.org/3';
/** The decades the grid may ask for (AC-27): the 1950s to the 2020s. */
export const DECADES = PICKABLE;
/** TMDB serves at most 500 pages of a list. */
export const MAX_PAGE = 500;

export type TmdbState = 'ok' | 'missing' | 'refused' | 'unreachable';

export class TmdbError extends Error {
  constructor(readonly state: Exclude<TmdbState, 'ok'>) {
    super(`tmdb ${state}`);
  }
}

/** TMDB no longer knows the title asked for (404): a details call leaves it out. */
class GoneError extends TmdbError {
  constructor() {
    super('unreachable');
  }
}

/** Text without NUL and without lone surrogates (the database's JSON refuses both), trimmed. */
export function cleanText(v: unknown): string {
  if (typeof v !== 'string') return '';
  let out = '';
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c === 0) continue;
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = v.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) {
        out += v[i] + v[i + 1];
        i++;
      }
      continue;
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue;
    out += v[i];
  }
  return out.trim();
}

/** The first `max` characters (code points) of `s`. */
export function cut(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, max).join('');
}

function yearOf(date: unknown): number | null {
  if (typeof date !== 'string') return null;
  const m = /^(\d{4})-/.exec(date);
  const y = m ? Number(m[1]) : NaN;
  return intIn(y, MIN_YEAR, MAX_YEAR) ? y : null;
}

/** One TMDB list result as a title item, or null when it has no usable id or no name in either field. */
export function mapResult(media: Media, raw: unknown): TitleItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!intIn(r.id, 1, MAX_INT)) return null;
  let name = cleanText(media === 'movie' ? r.title : r.name);
  let originalName = cleanText(media === 'movie' ? r.original_title : r.original_name);
  if (!name && !originalName) return null;
  if (!name) name = originalName;
  if (!originalName) originalName = name;
  const poster = typeof r.poster_path === 'string' && r.poster_path.length <= MAX_POSTER && POSTER.test(r.poster_path) ? r.poster_path : null;
  const language = typeof r.original_language === 'string' && LANGUAGE.test(r.original_language) ? r.original_language : null;
  const genreIds = (Array.isArray(r.genre_ids) ? r.genre_ids : []).filter((g): g is number => intIn(g, 1, MAX_INT)).slice(0, MAX_GENRES);
  const votes = typeof r.vote_count === 'number' && Number.isFinite(r.vote_count) ? Math.min(Math.max(Math.floor(r.vote_count), 0), MAX_INT) : 0;
  return {
    media,
    id: r.id,
    name: cut(name, MAX_NAME),
    originalName: cut(originalName, MAX_NAME),
    year: yearOf(media === 'movie' ? r.release_date : r.first_air_date),
    poster,
    language,
    genreIds,
    voteCount: votes,
  };
}

export interface TitlePage {
  page: number;
  more: boolean;
  items: TitleItem[];
}

/** The largest TMDB answer read: a list page is a few KB, so 2 MB is far more than any real one. */
export const MAX_TMDB_BYTES = 2_000_000;

async function readJson(res: Response): Promise<unknown> {
  let text: string;
  try {
    text = await res.text();
  } catch {
    // the body was cut off (the time limits are applied while it comes, in api.ts withDeadline, R3.2-3)
    throw new TmdbError('unreachable');
  }
  if (text.length > MAX_TMDB_BYTES) throw new TmdbError('unreachable');
  try {
    return JSON.parse(text);
  } catch {
    throw new TmdbError('unreachable');
  }
}

async function get(path: string, params: Record<string, string>, token: string | undefined, fetchImpl: typeof fetch): Promise<unknown> {
  if (!token) throw new TmdbError('missing');
  const url = `${TMDB_API}${path}?${new URLSearchParams(params).toString()}`;
  let res: Response;
  try {
    res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  } catch {
    throw new TmdbError('unreachable');
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel().catch(() => undefined);
    throw new TmdbError('refused');
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => undefined);
    throw new GoneError();
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new TmdbError('unreachable');
  }
  return readJson(res);
}

/** One page of the most-voted titles of a kind and decade (and original language, AC-28), adult titles left out. */
export async function discover(media: Media, decade: number, page: number, token: string | undefined, fetchImpl: typeof fetch, language: string | null = null): Promise<TitlePage> {
  const from = `${decade}-01-01`;
  const to = `${decade + 9}-12-31`;
  const params: Record<string, string> =
    media === 'movie'
      ? { include_adult: 'false', 'primary_release_date.gte': from, 'primary_release_date.lte': to, sort_by: 'vote_count.desc', page: String(page) }
      : { include_adult: 'false', 'first_air_date.gte': from, 'first_air_date.lte': to, sort_by: 'vote_count.desc', page: String(page) };
  if (language) params.with_original_language = language;
  const body = (await get(`/discover/${media}`, params, token, fetchImpl)) as { results?: unknown; total_pages?: unknown } | null;
  const results = Array.isArray(body?.results) ? body.results : [];
  const total = typeof body?.total_pages === 'number' ? body.total_pages : 0;
  // a title TMDB lists twice on one page is given once (a batch names each key once, section 5's Rules)
  const ids = new Set<number>();
  const items: TitleItem[] = [];
  for (const r of results) {
    const t = mapResult(media, r);
    if (!t || ids.has(t.id)) continue;
    ids.add(t.id);
    items.push(t);
  }
  return { page, more: page < Math.min(total, MAX_PAGE), items };
}

/** Distinct whole numbers from 1 to MAX_INT, in their order, at most `max`. */
function idList(values: unknown[], max: number, not?: number): number[] {
  const out: number[] = [];
  for (const v of values) {
    if (out.length >= max) break;
    if (intIn(v, 1, MAX_INT) && v !== not && !out.includes(v)) out.push(v);
  }
  return out;
}

const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * A title's details from TMDB's details answer with `credits` and `recommendations` appended (AC-52), brought inside
 * the bounds of the database's _valid_details: the running time (a film's `runtime`; a series' first episode run
 * time) or null; the directors (a film's crew with the job Director) or the creators (a series' `created_by`), at most
 * 10; the first 5 cast by TMDB's billing order; TMDB's recommendations of the same kind, adult titles and the title
 * itself left out, at most 20. Each list holds an id once.
 */
export function mapDetails(media: Media, raw: unknown): Details {
  const r = obj(raw);
  const credits = obj(r.credits);
  const minutes = media === 'movie' ? r.runtime : arr(r.episode_run_time)[0];
  const runtime = intIn(minutes, 0, MAX_RUNTIME) ? minutes : null;
  const makers = media === 'movie'
    ? idList(arr(credits.crew).filter((c) => obj(c).job === 'Director').map((c) => obj(c).id), MAX_MAKERS)
    : idList(arr(r.created_by).map((c) => obj(c).id), MAX_MAKERS);
  const billed = arr(credits.cast)
    .map((c, i) => ({ id: obj(c).id, order: typeof obj(c).order === 'number' ? (obj(c).order as number) : Number.MAX_SAFE_INTEGER, i }))
    .sort((a, b) => a.order - b.order || a.i - b.i);
  const cast = idList(billed.map((c) => c.id), MAX_CAST);
  const recs = idList(arr(obj(r.recommendations).results).filter((x) => obj(x).adult !== true).map((x) => obj(x).id), MAX_RECS, typeof r.id === 'number' ? r.id : undefined);
  return { runtime, makers, cast, recs };
}

/**
 * Up to 20 titles of one kind, by id, from TMDB's details (AC-36: a blanked title fetched again; AC-52: the details),
 * one request each with `credits` and `recommendations` appended. TMDB's details give `genres` as objects where a list
 * gives `genre_ids`; the listing mapping is otherwise the list's.
 * - `gone` (R4.1-3, D-108): the ids TMDB no longer knows (404), and those whose answer is no usable title (not an
 *   object, another id than the one asked for, or no name), so the page records them as checked.
 * - An id whose request failed otherwise (unreachable, cut off, too large) is in neither list, and the other titles of
 *   the call still come (Manager's re-check, D-109); the page counts it as not checked.
 * - A refused request, a missing token, or every request of the call failing, fails the whole call, as one word.
 */
export async function details(
  media: Media,
  ids: readonly number[],
  token: string | undefined,
  fetchImpl: typeof fetch,
): Promise<{ items: DetailItem[]; gone: number[] }> {
  const gone = new Set<number>();
  let failed = 0;
  const got = await Promise.all(
    ids.map(async (id) => {
      let body: unknown;
      try {
        body = await get(`/${media}/${id}`, { append_to_response: 'credits,recommendations' }, token, fetchImpl);
      } catch (e) {
        if (e instanceof GoneError) {
          gone.add(id);
          return null;
        }
        if (e instanceof TmdbError && e.state === 'unreachable') {
          failed++;
          return null;
        }
        throw e;
      }
      const r = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
      const genreIds = r && Array.isArray(r.genres) ? r.genres.map((g) => (g && typeof g === 'object' ? (g as { id?: unknown }).id : undefined)) : [];
      const t = r ? mapResult(media, { ...r, genre_ids: genreIds }) : null;
      // the answer must be the title asked for, with a name
      if (!r || !t || t.id !== id) {
        gone.add(id);
        return null;
      }
      return { ...t, details: mapDetails(media, r) } as DetailItem;
    }),
  );
  if (ids.length > 0 && failed === ids.length) throw new TmdbError('unreachable');
  return { items: got.filter((t): t is DetailItem => t !== null), gone: ids.filter((id) => gone.has(id)) };
}

/**
 * One page (1 to 25) of TMDB's most-voted titles of a kind, of any year and language, adult titles left out: the 500
 * titles "New for both" stores as well known (AC-52).
 */
export async function topList(media: Media, page: number, token: string | undefined, fetchImpl: typeof fetch): Promise<TitlePage> {
  const body = (await get(`/discover/${media}`, { include_adult: 'false', sort_by: 'vote_count.desc', page: String(page) }, token, fetchImpl)) as { results?: unknown; total_pages?: unknown } | null;
  const results = Array.isArray(body?.results) ? body.results : [];
  const total = typeof body?.total_pages === 'number' ? body.total_pages : 0;
  const ids = new Set<number>();
  const items: TitleItem[] = [];
  for (const r of results) {
    const t = mapResult(media, r);
    if (!t || ids.has(t.id)) continue;
    ids.add(t.id);
    items.push(t);
  }
  return { page, more: page < Math.min(total, TOP_PAGES), items };
}

/** The most results `/api/search` gives for one name (AC-51). */
export const SEARCH_RESULTS = 5;

/**
 * TMDB's title search for one name of a kind (AC-51), adult titles left out: at most 5 results with the mapped fields,
 * those with the same name (case, accents and punctuation ignored, AC-43) first, so that a name TMDB lists below four
 * others is still matched. The name goes to TMDB in the search's query, as TMDB's API asks; the page sends it to the
 * function in a POST body only (AC-45).
 */
export async function search(media: Media, name: string, token: string | undefined, fetchImpl: typeof fetch): Promise<TitleItem[]> {
  const body = (await get(`/search/${media}`, { query: name, include_adult: 'false', page: '1' }, token, fetchImpl)) as { results?: unknown } | null;
  const results = Array.isArray(body?.results) ? body.results : [];
  const ids = new Set<number>();
  const items: TitleItem[] = [];
  for (const r of results) {
    const t = mapResult(media, r);
    if (!t || ids.has(t.id)) continue;
    ids.add(t.id);
    items.push(t);
  }
  const same = new Set(exactMatches(name, items));
  return [...items.filter((t) => same.has(t)), ...items.filter((t) => !same.has(t))].slice(0, SEARCH_RESULTS);
}

/** Whether TMDB accepts the token (AC-18), as one word. */
export async function checkToken(token: string | undefined, fetchImpl: typeof fetch): Promise<TmdbState> {
  try {
    const body = (await get('/authentication', {}, token, fetchImpl)) as { success?: unknown } | null;
    return body?.success === true ? 'ok' : 'refused';
  } catch (e) {
    if (e instanceof TmdbError) return e.state;
    return 'unreachable';
  }
}
