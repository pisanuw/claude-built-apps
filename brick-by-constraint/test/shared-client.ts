/**
 * The page's one sign-in client for the tests of a change of person: a real supabase-js client whose session follows
 * sign-in and sign-out, with auth.hintwise.org's user and sign-out answered here and the Data API by
 * test/pglite-rest.ts over the migrations, so row level security and `user_id default auth.uid()` decide whose
 * account a request writes to. `repos` is the wiring of src/main.ts (`personRepos`).
 */
import { createClient } from '@supabase/supabase-js';
import { parseLayerText } from '../src/core/layer-text';
import { brickText, tileGreedy } from '../src/core/tiling';
import type { ModelFields } from '../src/lib/models';
import { personRepos } from '../src/lib/person-client';
import { CLIENT_OPTIONS, type AppClient } from '../src/lib/supabase';
import { SAMPLES } from '../src/samples';
import { PgRest, SCHEMA, subjectOf, tokenFor } from './pglite-rest';

export const URL_ = 'https://auth.hintwise.org';
export const A = '00000000-0000-4000-8000-0000000000aa';
export const B = '00000000-0000-4000-8000-0000000000bb';
const JSON_TYPE = { 'content-type': 'application/json' };

export function fieldsOf(i: number, name: string): ModelFields {
  const s = SAMPLES[i];
  const r = parseLayerText(s.text);
  if (!r.ok) throw new Error('sample');
  return { name, source: 'sample', voxels: s.text, bricks: brickText(tileGreedy(r.model)), settings: {}, metrics: { bricks: 10, verdict: 'Holds together' } };
}

let clients = 0;

/** Waits for `cond` over at most `turns` turns of the event loop (a count, so a slow machine only takes longer). */
export async function until(cond: () => boolean, turns = 5000): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
  throw new Error(`not so after ${turns} turns: ${cond}`);
}

export async function sharedWorld() {
  const rest = await PgRest.start();
  await rest.addUser(A, 'aa@example.com');
  await rest.addUser(B, 'bb@example.com');
  const base = rest.fetch();
  /** Every Data API request, as "METHOD path as A". */
  const sent: string[] = [];
  const holds: { request: string; reached: () => void; wait: Promise<void> }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const who = subjectOf(new Headers(init?.headers).get('authorization') ?? undefined);
    if (url.pathname.startsWith('/auth/v1/user')) {
      if (!who) return new Response('{"message":"no"}', { status: 401, headers: JSON_TYPE });
      return new Response(JSON.stringify({ id: who, email: `${who.slice(-2)}@example.com`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' }), { status: 200, headers: JSON_TYPE });
    }
    if (url.pathname.startsWith('/auth/v1/logout')) return new Response(null, { status: 204 });
    const request = `${init?.method ?? 'GET'} ${url.pathname.replace('/rest/v1/', '')}`;
    sent.push(`${request} as ${who === A ? 'A' : who === B ? 'B' : who}`);
    const i = holds.findIndex((h) => h.request === request);
    if (i >= 0) {
      const [h] = holds.splice(i, 1);
      h.reached();
      await h.wait;
    }
    return base(input, init);
  }) as typeof fetch;
  const shared = createClient(URL_, 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, detectSessionInUrl: false, autoRefreshToken: false, storageKey: `sb-test-${++clients}` },
    global: { fetch: fetchImpl },
  }) as unknown as AppClient;
  const signIn = async (who: string): Promise<void> => {
    const { error } = await shared.auth.setSession({ access_token: tokenFor(who), refresh_token: 'refresh' });
    if (error) throw error;
  };
  const signOut = async (): Promise<void> => void (await shared.auth.signOut({ scope: 'local' }));
  return {
    rest,
    shared,
    sent,
    repos: personRepos(() => shared, { url: URL_, anonKey: 'anon-key' }, fetchImpl),
    signIn,
    signOut,
    /** Another tab: whoever is signed in signs out, and `who` signs in. */
    changeTo: async (who: string): Promise<void> => {
      await signOut();
      await signIn(who);
    },
    /** The names of the models in `who`'s account, read past the API. */
    names: async (who: string) => (await rest.db.query<{ name: string }>(`select name from ${SCHEMA}.models where user_id = $1 order by name`, [who])).rows.map((r) => r.name),
    seed: async (who: string, f: ModelFields): Promise<string> =>
      (await rest.db.query<{ id: string }>(`insert into ${SCHEMA}.models (user_id, name, source_kind, voxels, bricks) values ($1, $2, $3, $4, $5) returning id`, [who, f.name, f.source, f.voxels, f.bricks])).rows[0].id,
    /** The next `request` ("GET models") is answered only after `release`; `reached` settles once it has been sent. */
    hold: (request: string) => {
      let release!: () => void;
      let reached!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      const at = new Promise<void>((r) => (reached = r));
      holds.push({ request, reached, wait });
      return { release, reached: at };
    },
    close: () => rest.db.close(),
  };
}

export type SharedWorld = Awaited<ReturnType<typeof sharedWorld>>;
