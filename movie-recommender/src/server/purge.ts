/**
 * The daily purge (AC-36; SPEC.md section 6, TMDB's terms: nothing cached longer than 6 months). Netlify runs the
 * scheduled function `purge` (src/server/purge-netlify.ts, bundled by scripts/build-function.mjs into
 * netlify/functions/purge.mjs) once a day; it calls `purge_stale_titles` through the Data API as `anon`, the one
 * function `anon` may run (section 5), with the public anon key. The answer is counts only. Nothing is logged.
 */
export interface PurgeCounts {
  blanked: number;
  deleted: number;
}

/** The longest a run waits for the database; Netlify stops a scheduled run after 30 seconds. */
export const PURGE_TIMEOUT_MS = 20_000;

export async function runPurge(supabaseUrl: string, anonKey: string, fetchImpl: typeof fetch, schema = 'app_movie_recommender'): Promise<PurgeCounts> {
  if (!supabaseUrl || !anonKey) throw new Error('purge: the Supabase address or the public key is not set');
  const res = await fetchImpl(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/purge_stale_titles`, {
    method: 'POST',
    headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json', 'content-profile': schema, accept: 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(PURGE_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`purge: the database answered ${res.status}`);
  }
  const body = (await res.json()) as { ok?: unknown; blanked?: unknown; deleted?: unknown };
  if (body?.ok !== true || typeof body.blanked !== 'number' || typeof body.deleted !== 'number') throw new Error('purge: an unexpected answer');
  return { blanked: body.blanked, deleted: body.deleted };
}
