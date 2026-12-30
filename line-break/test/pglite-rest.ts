/**
 * A small stand-in for Supabase's Data API (PostgREST) over PGlite holding migration 0001, for the requests the
 * function's live store makes (src/server/store.ts): `POST /rest/v1/rpc/<function>` with the arguments by name, the
 * schema in `Content-Profile`, and the key in `apikey`. Each call runs in its own transaction as `anon` (the store
 * sends only the anon key), so the grants and the functions decide as on the live service; an unknown function is
 * PostgREST's 404 (PGRST202), a privilege error its 401, another schema its 406. Brick-by-constraint's
 * test/pglite-rest.ts is the pattern; this one keeps only what the store uses.
 */
import { startDb, S, type Db } from './db';

export interface RestCall {
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

export class PgRest {
  /** Every call, for tests that check what the store sent. */
  readonly calls: RestCall[] = [];
  /** When set, every request fails as a network error would (the database cannot be reached). */
  down = false;

  private constructor(readonly d: Db) {}

  static async start(): Promise<PgRest> {
    return new PgRest(await startDb());
  }

  readonly fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
    this.calls.push({ url, headers, body });
    if (this.down) throw new TypeError('fetch failed');
    const m = /^https:\/\/[^/]+\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url);
    if (init?.method !== 'POST' || !m) return json(404, { code: 'PGRST125', message: 'Invalid path' });
    if ((headers['content-profile'] ?? 'public') !== S) return json(406, { code: 'PGRST106', message: 'The schema must be one of the exposed schemas' });
    const fn = m[1];
    const exists = await this.d.su<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 and p.proname = $2`, [S, fn]);
    if (!exists[0].n) return json(404, { code: 'PGRST202', message: `Could not find the function ${S}.${fn}` });
    const args = Object.entries((body ?? {}) as Record<string, unknown>);
    for (const [k] of args) if (!/^[a-z_]+$/.test(k)) return json(400, { code: 'PGRST100', message: 'bad argument' });
    const sql = `select ${S}.${fn}(${args.map(([k], i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    const values = args.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    try {
      const rows = await this.d.as<{ r: unknown }>(null, sql, values);
      return json(200, rows[0].r);
    } catch (e) {
      const err = e as { code?: string; message?: string };
      return json(err.code === '42501' ? 401 : 400, { code: err.code ?? 'PGRST000', message: err.message ?? 'error' });
    }
  }) as typeof fetch;
}
