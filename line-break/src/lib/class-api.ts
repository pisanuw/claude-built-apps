/**
 * A class member's calls (AC-69): `class_info`, `join_class` and `leave_class`, which section 5 grants to `anon`. The
 * page calls them through the Data API with the public anon key only, by `fetch`, never through the signed-in client:
 * no request made for a class carries a session token, even when the player is signed in (AC-70). The class answers
 * themselves go through `/api/answers` (src/lib/answers-api.ts).
 *
 * Every answer is sorted into the function's own fields, an error code of section 5's contract, or `unavailable` (a
 * network failure, a time-out, a status other than 200, or an answer that is not the contract). Without the Supabase
 * values (the preview build) there is no class service: `preview`.
 */
import { APP_SCHEMA, supabaseEnv, type SupabaseEnv } from './supabase';

export type ClassCall<T> = { readonly kind: 'ok'; readonly value: T } | { readonly kind: 'error'; readonly code: string } | { readonly kind: 'unavailable' } | { readonly kind: 'preview' };

export interface ClassApi {
  info(code: string): Promise<ClassCall<{ name: string }>>;
  join(code: string, memberHash: string, adjective: number, noun: number): Promise<ClassCall<{ adjective: number; noun: number }>>;
  leave(code: string, memberHash: string): Promise<ClassCall<Record<string, never>>>;
}

export const CLASS_TIMEOUT_MS = 10_000;

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isWord = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 63;

export function httpClassApi(env: SupabaseEnv | null = supabaseEnv(), f: typeof fetch = (...a) => fetch(...a), timeoutMs = CLASS_TIMEOUT_MS): ClassApi {
  async function rpc(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown> | 'unavailable' | 'preview'> {
    if (!env) return 'preview';
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const res = await f(`${env.url.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: env.anonKey,
          authorization: `Bearer ${env.anonKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'content-profile': APP_SCHEMA,
          'accept-profile': APP_SCHEMA,
        },
        body: JSON.stringify(args),
        credentials: 'omit',
        cache: 'no-store',
        signal: abort.signal,
      });
      if (res.status !== 200) return 'unavailable';
      const body = (await res.json()) as unknown;
      return isObj(body) && typeof body.ok === 'boolean' ? body : 'unavailable';
    } catch {
      return 'unavailable';
    } finally {
      clearTimeout(timer);
    }
  }
  const sorted = <T>(r: Record<string, unknown> | 'unavailable' | 'preview', value: (b: Record<string, unknown>) => T | null): ClassCall<T> => {
    if (r === 'unavailable' || r === 'preview') return { kind: r };
    if (r.ok === false) return typeof r.error === 'string' ? { kind: 'error', code: r.error } : { kind: 'unavailable' };
    const v = value(r);
    return v === null ? { kind: 'unavailable' } : { kind: 'ok', value: v };
  };
  return {
    info: async (code) => sorted(await rpc('class_info', { code }), (b) => (typeof b.name === 'string' ? { name: b.name } : null)),
    join: async (code, memberHash, adjective, noun) =>
      sorted(await rpc('join_class', { code, member_hash: memberHash, adjective, noun }), (b) => (isWord(b.adjective) && isWord(b.noun) ? { adjective: b.adjective, noun: b.noun } : null)),
    leave: async (code, memberHash) => sorted(await rpc('leave_class', { code, member_hash: memberHash }), () => ({})),
  };
}
