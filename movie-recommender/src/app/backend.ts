/**
 * What the page asks of the back end: the schema's functions through the one shared supabase-js client (so each
 * request carries the token in this browser's storage when it leaves), and `/api/titles` with that same token.
 * Every writing call sends the person the page shows as `p_me`: if another person has signed in in this browser
 * meanwhile, the database answers `session_changed` and writes nothing (AC-20). Every reading answer carries `me`,
 * and the page drops one that is not the person shown.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DetailItem, Media, TitleItem } from '../core/title';

export interface Card {
  media: Media;
  id: number;
  name: string | null;
  year: number | null;
  poster: string | null;
  language: string | null;
  stale: boolean;
}

/** A card of the rating queue (next_to_rate): the person's own episode count and press, and an open question (AC-50). */
export interface QueueCard extends Card {
  episodes: number | null;
  question: 'seen_it' | 'note' | null;
  /** The person pressed "We watched this together" on it (their own press only). */
  together: boolean;
  /** A series in the queue's last group: 1 or 2 imported episodes, not put first by the other's rating (AC-47, D-87). */
  few: boolean;
}

/** A reason of a suggestion (AC-58): a title the person liked (with the other, "both"), or "Well known". */
export interface Reason {
  kind: 'both' | 'mine' | 'well_known';
  via?: 'recommends' | 'maker' | 'cast';
  media?: Media;
  id?: number;
  name?: string;
}

/** The person's own "Want to see" or "Not for me" on a title (AC-66), or neither. */
export type Intent = 'want' | 'not_for_me' | null;

/** An item of "New for both" (new_for_both): a card, its reasons, and the person's own "Want to see". `intent` is set by
 * the page after a press in this view (AC-66); the next read gives `want` again. */
export interface NewItem extends Card {
  reasons: Reason[];
  want: boolean;
  intent?: Intent;
  /** Set by the page after "Seen it" in this view (CR-44); the next read leaves the title out. */
  seen?: boolean;
}

/** A title of "Show me" (show_lists' for_me): a card and the person's own "Want to see" (AC-66). */
export interface ShowItem extends Card {
  want: boolean;
  intent?: Intent;
  seen?: boolean;
}

/** show_lists (AC-62 to AC-64): both lists, one offset for both, and the partner they were computed with. */
export interface ShowAnswer {
  me: string;
  on: boolean;
  for_me: ShowItem[];
  for_them: Card[];
  more_for_me: boolean;
  more_for_them: boolean;
  partner: Partner | null;
}

/** An item of "We disagree" (disagreements, AC-65): a card and both ratings. */
export interface DisagreeItem extends Card {
  mine: number;
  theirs: number;
}

export interface NewAnswer {
  me: string;
  ready: boolean;
  need_mine: number;
  partner_ready: boolean;
  tested: boolean;
  items: NewItem[];
}

/** The person's own test of their suggestions (test_suggestions, AC-56). */
export interface TestResult {
  me: string;
  liked: number;
  not_liked: number;
  ours: number | null;
  popular: number | null;
  passes: boolean;
}

export interface Partner {
  name: string;
  /** Opaque: the same for one membership of the partner, another for the next; no date, time or id (CR-9). */
  key: string;
}

export interface Status {
  ok: true;
  me: string;
  member: boolean;
  starter: boolean;
  admin: boolean;
  /** The partner's name and key: two partners are told apart by both (R1.2-1, CR-9). */
  partner: Partner | null;
  invite: { expires_at: string } | null;
  has_marks: boolean;
  share: { titles_mine: boolean; titles_on: boolean; loved_mine: boolean; loved_on: boolean };
}

export type Refusal = { ok: false; error: string };
export type Answer<T> = (T & { ok: true }) | Refusal;

export interface Mark {
  media: Media;
  id: number;
  seen: boolean;
  rating: number | null;
  skipped: boolean;
  intent?: string | null;
  private?: boolean;
}

export interface TitlePage {
  page: number;
  more: boolean;
  items: TitleItem[];
}

/** A request that did not get an answer from the function or the database (network, 5xx, an odd answer). */
export class BackendError extends Error {
  constructor(readonly kind: 'network' | 'auth' | 'server' | 'tmdb', message: string = kind) {
    super(message);
  }
}

export type ApiFetch = (path: string, init: RequestInit) => Promise<Response>;

export type AppClient = Pick<SupabaseClient, 'auth' | 'rpc'>;

export interface Backend {
  rpc<T>(fn: string, args?: Record<string, unknown>): Promise<Answer<T>>;
  /** One page of the most-voted titles of a kind and decade, in one original language or any (AC-27, AC-28). */
  titles(kind: Media, page: number, decade?: number, language?: string | null): Promise<TitlePage>;
  /** The listing fields of up to 20 titles of a kind, fetched again (AC-36), with their details (AC-52), and the ids
   * asked for that TMDB no longer knows (R4.1-3). */
  details(kind: Media, ids: number[]): Promise<{ items: DetailItem[]; gone: number[] }>;
  /** One page (1 to 25) of TMDB's most-voted titles of a kind, which "New for both" stores as well known (AC-52). */
  topTitles(kind: Media, page: number): Promise<TitlePage>;
  /** At most 5 results for each of up to 20 names of a kind, in a POST body (AC-45, AC-51). */
  search(kind: Media, names: string[]): Promise<TitleItem[][]>;
  /** Whether the function reaches TMDB now (`/api/health`, AC-18; asked without the sign-in token, which it does not
   * need). False for any other answer or none. */
  tmdbUp(): Promise<boolean>;
}

export function makeBackend(client: AppClient, apiFetch: ApiFetch): Backend {
  /** A request to the function with the person's token: 'auth' for 401 and 403, 'tmdb' for anything else that fails.
   * A body goes as a POST (the search's names never go in the address, AC-45). */
  async function api<T>(path: string, body?: unknown): Promise<T> {
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new BackendError('auth');
    let res: Response;
    try {
      res = await apiFetch(path, body === undefined
        ? { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } }
        : { method: 'POST', headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      throw new BackendError('network');
    }
    if (res.status === 401 || res.status === 403) throw new BackendError('auth');
    if (!res.ok) throw new BackendError('tmdb');
    try {
      const body = (await res.json()) as T | null;
      if (!body || typeof body !== 'object') throw new Error('odd');
      return body;
    } catch {
      throw new BackendError('tmdb');
    }
  }

  return {
    async rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<Answer<T>> {
      let result: { data: unknown; error: { code?: string; message?: string } | null };
      try {
        result = (await client.rpc(fn, args)) as typeof result;
      } catch {
        throw new BackendError('network');
      }
      if (result.error) {
        const code = result.error.code ?? '';
        throw new BackendError(code === '42501' || code.startsWith('PGRST3') ? 'auth' : 'server', result.error.message ?? code);
      }
      const data = result.data as Answer<T> | null;
      if (!data || typeof data !== 'object' || typeof (data as { ok?: unknown }).ok !== 'boolean') throw new BackendError('server', 'odd answer');
      return data;
    },

    async titles(kind: Media, page: number, decade = 1990, language: string | null = null): Promise<TitlePage> {
      const body = await api<TitlePage>(`/api/titles?kind=${kind}&decade=${decade}&page=${page}${language ? `&language=${language}` : ''}`);
      if (!Array.isArray(body.items)) throw new BackendError('tmdb');
      return body;
    },

    async details(kind: Media, ids: number[]): Promise<{ items: DetailItem[]; gone: number[] }> {
      const body = await api<{ items: DetailItem[]; gone?: unknown }>(`/api/details?kind=${kind}&ids=${ids.join(',')}`);
      if (!Array.isArray(body.items)) throw new BackendError('tmdb');
      // only ids that were asked for count as gone
      const gone = Array.isArray(body.gone) ? ids.filter((id) => (body.gone as unknown[]).includes(id)) : [];
      return { items: body.items, gone };
    },

    async topTitles(kind: Media, page: number): Promise<TitlePage> {
      const body = await api<TitlePage>(`/api/titles?kind=${kind}&list=top&page=${page}`);
      if (!Array.isArray(body.items)) throw new BackendError('tmdb');
      return body;
    },

    async tmdbUp(): Promise<boolean> {
      try {
        const res = await apiFetch('/api/health', { headers: { accept: 'application/json' } });
        if (!res.ok) return false;
        const body = (await res.json()) as { tmdb?: unknown } | null;
        return body?.tmdb === 'ok';
      } catch {
        return false;
      }
    },

    async search(kind: Media, names: string[]): Promise<TitleItem[][]> {
      const body = await api<{ results: TitleItem[][] }>('/api/search', { kind, names });
      if (!Array.isArray(body.results) || body.results.length !== names.length || !body.results.every(Array.isArray)) throw new BackendError('tmdb');
      return body.results;
    },
  };
}
