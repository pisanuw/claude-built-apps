// @vitest-environment node
/**
 * The saved rule's calls (src/lib/rule-api.ts, AC-65) through the real supabase-js against PGlite holding 0001
 * (test/pglite-data.ts), so the `rules` table's row level security decides: a person reads and writes their own row
 * only, an upsert replaces it, and the session's own token is sent while it is fresh (R3.1-14, D-90).
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { AccountError, type DataClient, type Query } from '../src/lib/account-api';
import { supabaseRules } from '../src/lib/rule-api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { DataApi, tokenFor } from './pglite-data';
import { uid } from './db';

const A = uid(0xc1);
const B = uid(0xc2);

let rest: DataApi;
const clientFor = (who: string | null) =>
  createClient('https://auth.hintwise.org', 'anon-key', {
    ...CLIENT_OPTIONS,
    auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: rest.fetch(), headers: who ? { Authorization: `Bearer ${tokenFor(who)}` } : {} },
  }) as unknown as DataClient;
const q = <T,>(p: Promise<T>): Query => Object.assign(p, { setHeader: function (this: Query) { return this; } }) as unknown as Query;

beforeAll(async () => {
  rest = await DataApi.start();
  await rest.d.addUser(A, 'ann@example.com', 'Ann');
  await rest.d.addUser(B, 'bob@example.com');
});

describe('the saved rule (AC-65)', () => {
  it('reads null before a save, saves with updated_at, replaces on a second save, and reads back the person’s own row', async () => {
    const t = new Date('2026-12-29T10:00:00Z');
    const mine = supabaseRules(clientFor(A), undefined, () => t);
    expect(await mine.load(A)).toBeNull();
    await mine.save(A, 'function breakLines(p) {\n  return [];\n}\n');
    await mine.save(A, 'function breakLines(p) {\n  return [1];\n}\n');
    expect(await mine.load(A)).toBe('function breakLines(p) {\n  return [1];\n}\n');
    const rows = await rest.d.su<{ source: string; updated_at: Date }>('select source, updated_at from app_line_break.rules where user_id = $1', [A]);
    expect(rows).toHaveLength(1);
    expect(new Date(rows[0].updated_at).toISOString()).toBe(t.toISOString());
  });

  it('row level security: another person neither reads nor writes it, and a visitor not signed in is refused', async () => {
    expect(await supabaseRules(clientFor(B)).load(A)).toBeNull();
    await expect(supabaseRules(clientFor(B)).save(A, 'not yours')).rejects.toBeInstanceOf(AccountError);
    await expect(supabaseRules(clientFor(null)).save(A, 'nobody')).rejects.toBeInstanceOf(AccountError);
    expect(await supabaseRules(clientFor(A)).load(A)).toBe('function breakLines(p) {\n  return [1];\n}\n');
  });

  it('sends the session’s own fresh token, not the client’s stored one; one with under a minute left is not sent', async () => {
    // The client still holds A's token; the session's token names B.
    await supabaseRules(clientFor(A), () => tokenFor(B)).save(B, 'Bob’s');
    expect(await supabaseRules(clientFor(B)).load(B)).toBe('Bob’s');
    const late = () => new Date(Date.now() + 3600_000 - 30_000);
    expect(await supabaseRules(clientFor(A), () => tokenFor(B), late).load(B)).toBeNull();
  });

  it('an unreachable database, an error and an odd answer are AccountErrors', async () => {
    const fake = (select: Query, upsert: Query): DataClient => ({
      rpc: () => q(Promise.resolve({ data: null, error: null })),
      from: () => ({ select: () => ({ eq: () => select }), upsert: () => upsert }),
    });
    const down = supabaseRules(fake(q(Promise.reject(new Error('down'))), q(Promise.reject(new Error('down')))));
    await expect(down.load(A)).rejects.toThrow('rules: could not reach the database');
    await expect(down.save(A, 'x')).rejects.toThrow('rules: could not reach the database');
    const refused = supabaseRules(fake(q(Promise.resolve({ data: null, error: { message: 'denied' } })), q(Promise.resolve({ data: null, error: { message: 'denied' } }))));
    await expect(refused.load(A)).rejects.toThrow('rules: denied');
    await expect(refused.save(A, 'x')).rejects.toThrow('rules: denied');
    const odd = supabaseRules(fake(q(Promise.resolve({ data: { not: 'rows' }, error: null })), q(Promise.resolve({ data: null, error: null }))));
    await expect(odd.load(A)).rejects.toThrow('rules: unexpected answer');
    expect(await supabaseRules(fake(q(Promise.resolve({ data: [{ source: 7 }], error: null })), q(Promise.resolve({ data: null, error: null })))).load(A)).toBeNull();
  });
});
