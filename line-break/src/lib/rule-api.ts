/**
 * The signed-in person's saved rule (AC-65): their one row of `rules` (SPEC section 5: own row for all four
 * operations), read and written through supabase-js as that person, so row level security decides. Each request
 * carries the token of the session the page's person came from, as src/lib/account-api.ts's calls do (R3.1-14), while
 * it has more than a minute left (D-90). A failure throws an `AccountError`.
 */
import { AccountError, fresh, type DataClient, type Query } from './account-api';

export interface RuleApi {
  /** The person's saved rule, or null when they have none. */
  load(userId: string): Promise<string | null>;
  save(userId: string, source: string): Promise<void>;
}

async function send(p: Query, what: string): Promise<unknown> {
  let r: Awaited<Query>;
  try {
    r = await p;
  } catch {
    throw new AccountError(`${what}: could not reach the database`);
  }
  if (r.error) throw new AccountError(`${what}: ${r.error.message}`);
  return r.data;
}

export function supabaseRules(client: DataClient, token: () => string | null = () => null, now: () => Date = () => new Date()): RuleApi {
  const run = (q: Query, what: string) => {
    const t = token();
    return send(t && fresh(t, now()) ? q.setHeader('Authorization', `Bearer ${t}`) : q, what);
  };
  return {
    async load(userId) {
      const data = await run(client.from('rules').select('source').eq('user_id', userId), 'rules');
      if (!Array.isArray(data)) throw new AccountError('rules: unexpected answer');
      const row = data[0] as { source?: unknown } | undefined;
      return row && typeof row.source === 'string' ? row.source : null;
    },
    async save(userId, source) {
      await run(client.from('rules').upsert([{ user_id: userId, source, updated_at: now().toISOString() }], { onConflict: 'user_id' }), 'rules');
    },
  };
}
