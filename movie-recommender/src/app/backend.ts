/**
 * What the page asks of the back end: the schema's functions through the one shared supabase-js client (so each
 * request carries the token in this browser's storage when it leaves), and `/api/titles` with that same token.
 * Every writing call sends the person the page shows as `p_me`: if another person has signed in in this browser
 * meanwhile, the database answers `session_changed` and writes nothing (AC-20). Every reading answer carries `me`,
 * and the page drops one that is not the person shown.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Media, TitleItem } from '../core/title';

export interface Card {
  media: Media;
  id: number;
  name: string | null;
  year: number | null;
  poster: string | null;
  language: string | null;
  stale: boolean;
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
  titles(kind: Media, page: number): Promise<TitlePage>;
}

export function makeBackend(client: AppClient, apiFetch: ApiFetch): Backend {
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

    async titles(kind: Media, page: number): Promise<TitlePage> {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new BackendError('auth');
      let res: Response;
      try {
        res = await apiFetch(`/api/titles?kind=${kind}&decade=1990&page=${page}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
      } catch {
        throw new BackendError('network');
      }
      if (res.status === 401 || res.status === 403) throw new BackendError('auth');
      if (!res.ok) throw new BackendError('tmdb');
      try {
        const body = (await res.json()) as TitlePage;
        if (!Array.isArray(body.items)) throw new Error('odd');
        return body;
      } catch {
        throw new BackendError('tmdb');
      }
    },
  };
}
