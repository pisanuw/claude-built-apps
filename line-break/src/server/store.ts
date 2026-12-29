/**
 * The live `AnswerStore`: the schema's functions `record_answer`, `level_answers` and (World 4) `set_answers`, called through Supabase's
 * Data API (PostgREST) with the public URL and the anon key only, the same values the page's build has (deploy/
 * target.yml `env`; the deploy sets them on the site for the function too). No service-role key and no secret: the
 * anon key reaches only what section 5 grants to `anon`. A network failure, a timeout, a status other than 200 or an
 * answer that is not the contract's shape is `StoreUnavailable` (the function answers 503).
 */
import { StoreUnavailable, type AnswerStore, type LevelAnswersResult, type RecordResult } from './answers';
import type { RecordSetResult, SetAnswersResult } from './sets';

export const SCHEMA = 'app_line_break';
const TIMEOUT_MS = 8000;

export interface RestConfig {
  readonly url: string;
  readonly anonKey: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
}

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

export function restStore(config: RestConfig): AnswerStore {
  const doFetch = config.fetch ?? fetch;
  const base = config.url.replace(/\/+$/, '');

  async function rpc(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!base || !config.anonKey) throw new StoreUnavailable('not configured');
    let res: Response;
    try {
      res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: config.anonKey,
          authorization: `Bearer ${config.anonKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
          'content-profile': SCHEMA,
          'accept-profile': SCHEMA,
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS),
      });
    } catch (e) {
      throw new StoreUnavailable(`${fn}: ${(e as Error).name}`);
    }
    if (res.status !== 200) throw new StoreUnavailable(`${fn}: HTTP ${res.status}`);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new StoreUnavailable(`${fn}: not JSON`);
    }
    if (!isObject(body) || typeof body.ok !== 'boolean') throw new StoreUnavailable(`${fn}: not the contract`);
    return body;
  }

  return {
    async record(levelKey, playerHash, answer, moves): Promise<RecordResult> {
      const r = await rpc('record_answer', { level_key: levelKey, player_hash: playerHash, answer, moves, steps: null });
      if (r.ok) {
        if (typeof r.added !== 'boolean') throw new StoreUnavailable('record_answer: not the contract');
        return { ok: true, added: r.added };
      }
      return { ok: false, error: String(r.error) };
    },
    async levelAnswers(levelKey, maxEntries): Promise<LevelAnswersResult> {
      const r = await rpc('level_answers', { level_key: levelKey, max_entries: maxEntries });
      if (!r.ok) return { ok: false, error: String(r.error) };
      if (typeof r.total !== 'number' || typeof r.omitted !== 'number' || !Array.isArray(r.answers) || !Array.isArray(r.moves))
        throw new StoreUnavailable('level_answers: not the contract');
      return {
        ok: true,
        total: r.total,
        omitted: r.omitted,
        answers: (r.answers as unknown[]).filter(isObject).map((a) => ({ answer: a.answer, count: Number(a.count) })),
        moves: (r.moves as unknown[]).filter(isObject).map((m) => ({ moves: m.moves === null ? null : Number(m.moves), count: Number(m.count) })),
      };
    },
    async recordSet(setKey, playerHash, answers, steps): Promise<RecordSetResult> {
      const r = await rpc('record_answer', { level_key: setKey, player_hash: playerHash, answer: answers, moves: null, steps });
      if (r.ok) {
        if (typeof r.added !== 'boolean') throw new StoreUnavailable('record_answer: not the contract');
        return { ok: true, added: r.added };
      }
      return { ok: false, error: String(r.error) };
    },
    async setAnswers(setKey, maxRows): Promise<SetAnswersResult> {
      const r = await rpc('set_answers', { set_key: setKey, max_rows: maxRows });
      if (!r.ok) return { ok: false, error: String(r.error) };
      if (typeof r.omitted !== 'number' || !Array.isArray(r.rows)) throw new StoreUnavailable('set_answers: not the contract');
      return {
        ok: true,
        omitted: r.omitted,
        rows: (r.rows as unknown[]).filter(isObject).map((x) => ({ player: Number(x.player), answer: x.answer, steps: x.steps === null ? null : Number(x.steps) })),
      };
    },
  };
}

/** The store from the function's environment: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public values). */
export function storeFromEnv(env: Record<string, string | undefined>, f?: typeof fetch): AnswerStore {
  return restStore({ url: env.VITE_SUPABASE_URL ?? '', anonKey: env.VITE_SUPABASE_ANON_KEY ?? '', fetch: f });
}
