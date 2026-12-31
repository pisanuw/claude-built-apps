/**
 * AC-7: preparePool through the Data API (src/lib/api.ts on supabase-js, answered by test/pglite-rest.ts): the
 * organiser's rows go in, in batches of at most 100, and the same insert from a member and from a stranger is refused;
 * at most 200 a call and 500 a puzzle; it stops between batches when the person changes (S2-5). Also the Api's error
 * mapping and the zone helpers.
 */
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import limits from '../src/core/limits.json' with { type: 'json' };
import { messageFor } from '../src/core/messages';
import { drawSeeds, preparePool, type PoolRow } from '../src/core/pool';
import { formatInZone, knownZone, zoneList, browserZone } from '../src/core/zones';
import { ApiError, codeOfError, SupabaseApi } from '../src/lib/api';
import { CLIENT_OPTIONS } from '../src/lib/supabase';
import { S, uid } from './db';
import { PgRest, tokenFor } from './pglite-rest';

let rest: PgRest;
const A = uid(0x7a);
const B = uid(0x7b);
const D = uid(0x7d);
const api = (who: string) =>
  new SupabaseApi(
    createClient('https://auth.hintwise.org', 'anon-key', {
      ...CLIENT_OPTIONS,
      auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: `tps-pool-${who}` },
      global: { fetch: rest.fetch(), headers: { Authorization: `Bearer ${tokenFor(who)}` } },
    }),
  );
const count = async (sp: string) => (await rest.db.query<{ n: number }>(`select count(*)::int as n from ${S}.pool where season_puzzle_id = $1`, [sp])).rows[0].n;

let group: { group_id: string; season_puzzle_id: string; join_code: string };
beforeAll(async () => {
  rest = await PgRest.start();
  for (const p of [A, B, D]) await rest.addUser(p);
  const made = await api(A).createGroup('Pool club', 'UTC', true);
  if (!made.ok) throw new Error('group');
  group = made;
  expect(await api(B).joinGroup(made.join_code, 'Bea', true)).toMatchObject({ ok: true });
}, 60_000);

describe('AC-7: preparePool', () => {
  it("the organiser's 120 rows go in through the Data API in batches of at most 100, numbered from firstIdx", async () => {
    const batches: number[] = [];
    const a = api(A);
    const r = await preparePool({ id: group.season_puzzle_id, puzzle_key: 'p01', stages: 2 }, 120, 0, { insert: (rows) => (batches.push(rows.length), a.insertPool(rows)) });
    expect(r).toEqual({ ok: true, inserted: 120 });
    expect(batches.every((n) => n <= 100)).toBe(true);
    expect(batches.reduce((x, y) => x + y, 0)).toBe(120);
    expect(await count(group.season_puzzle_id)).toBe(120);
    expect(await api(A).poolStatus(group.season_puzzle_id)).toEqual({ ok: true, total: 120, claimed: 0, next_idx: 120 });
  });

  it('the same insert from a member and from a stranger is refused by the Data API, and nothing is added', async () => {
    for (const who of [B, D]) {
      const r = await preparePool({ id: group.season_puzzle_id, puzzle_key: 'p01', stages: 2 }, 3, 120, { insert: (rows) => api(who).insertPool(rows) });
      expect(r).toMatchObject({ ok: false, inserted: 0, reason: 'failed' });
      expect((r as { error: unknown }).error).toBeInstanceOf(ApiError);
      expect(((r as { error: ApiError }).error).code).toBe('not_allowed');
    }
    expect(await count(group.season_puzzle_id)).toBe(120);
  });

  it('at most 200 a call and never past 500 a puzzle (the trigger refuses the 501st)', async () => {
    const rows: PoolRow[][] = [];
    const sink = async (r: PoolRow[]) => void rows.push(r);
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 450, 0, { insert: sink })).toEqual({ ok: true, inserted: limits.poolPerCallMax });
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 50, 480, { insert: sink })).toEqual({ ok: true, inserted: 20 });
    expect(rows.flat().at(-1)?.idx).toBe(499);
    // R3.1-7: the 500 are counted on the rows stored, passed apart from the first index; the table's index bound holds.
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 50, 480, { insert: sink }, 10)).toEqual({ ok: true, inserted: 50 });
    expect(rows.flat().at(-1)?.idx).toBe(529);
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 50, 9990, { insert: sink }, 10)).toEqual({ ok: true, inserted: 10 });
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 50, 600, { insert: sink }, 490)).toEqual({ ok: true, inserted: 10 });
    const a = api(A);
    expect(await preparePool({ id: group.season_puzzle_id, puzzle_key: 'p01', stages: 2 }, 200, 120, { insert: (r) => a.insertPool(r) })).toEqual({ ok: true, inserted: 200 });
    expect(await preparePool({ id: group.season_puzzle_id, puzzle_key: 'p01', stages: 2 }, 200, 320, { insert: (r) => a.insertPool(r) })).toEqual({ ok: true, inserted: 180 });
    expect(await count(group.season_puzzle_id)).toBe(500);
    const extra = await rest.db
      .query(`insert into ${S}.pool (season_puzzle_id, user_id, idx, seed, salt, hash1) values ($1, $2, 500, 1, $3, $4)`, [group.season_puzzle_id, A, 'a'.repeat(32), 'b'.repeat(64)])
      .catch((e: Error) => e.message);
    expect(extra).toMatch(/too_many_inputs/);
  });

  it('a one-stage puzzle gets no second hash; an unknown puzzle is an error', async () => {
    const rows: PoolRow[] = [];
    await preparePool({ id: 'x', puzzle_key: 'p01', stages: 1 }, 2, 0, { insert: async (r) => void rows.push(...r) });
    expect(rows.map((r) => r.hash2)).toEqual([null, null]);
    await expect(preparePool({ id: 'x', puzzle_key: 'nope', stages: 2 }, 2, 0, { insert: async () => undefined })).rejects.toThrow(/no library puzzle/);
  });

  it('S2-5: it stops before the next batch once the person has changed', async () => {
    const sent: number[] = [];
    let current = true;
    const r = await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 150, 0, {
      insert: async (rows) => {
        sent.push(rows.length);
        current = false;
      },
      stillCurrent: () => current,
    });
    expect(r).toEqual({ ok: false, inserted: limits.poolBatch, reason: 'stopped' });
    expect(sent).toEqual([limits.poolBatch]);
    expect(await preparePool({ id: 'x', puzzle_key: 'p01', stages: 2 }, 5, 0, { insert: async () => undefined, stillCurrent: () => false })).toEqual({ ok: false, inserted: 0, reason: 'stopped' });
  });

  it('seeds are distinct integers from 1 to 2,147,483,647, drawn again on a repeat or a zero', () => {
    let calls = 0;
    const stub = (a: Uint32Array) => {
      calls++;
      // First draw: a zero, a repeat and the top bit set; then fresh values.
      const first = [0, 7, 7, 0x80000005];
      for (let i = 0; i < a.length; i++) a[i] = calls === 1 ? first[i % first.length] : 100 + i + calls * 10;
      return a;
    };
    const seeds = drawSeeds(4, stub);
    expect(new Set(seeds).size).toBe(4);
    expect(seeds.slice(0, 2)).toEqual([7, 5]);
    expect(seeds.every((s) => s >= 1 && s <= 2_147_483_647)).toBe(true);
    expect(new Set(drawSeeds(200)).size).toBe(200);
  });
});

describe('the Api: refusals pass through, Data API errors are mapped, a broken answer is an error', () => {
  it('maps constraint and trigger refusals to their codes', () => {
    expect(codeOfError({ code: 'P0001', message: 'too_many_seasons' })).toBe('too_many_seasons');
    expect(codeOfError({ code: '23514', message: 'too_many_puzzles' })).toBe('too_many_puzzles');
    expect(codeOfError({ code: '23514', message: 'too_many_inputs' })).toBe('too_many_inputs');
    expect(codeOfError({ code: '23514', message: 'puzzle_in_use' })).toBe('puzzle_in_use');
    expect(codeOfError({ code: '23505', message: 'duplicate key value violates unique constraint "season_puzzles_puzzle_key_key"' })).toBe('puzzle_taken');
    expect(codeOfError({ code: '23514', message: 'new row violates check constraint "season_puzzles_times_check"' })).toBe('bad_times');
    expect(codeOfError({ code: '42501', message: 'permission denied' })).toBe('not_allowed');
    expect(codeOfError({ code: 'PGRST000', message: 'boom' })).toBe('network');
    expect(codeOfError(null)).toBe('network');
    expect(messageFor('wait', '2026-12-12T10:00:00Z', () => '10:00')).toBe('Too many tries in a short time. Try again after 10:00.');
    expect(messageFor('wait')).toContain('a few minutes');
    expect(messageFor('wait', 'not a date')).toContain('a few minutes');
    expect(messageFor('nonsense')).toBe(messageFor('network'));
  });

  it('a function refused by the grants, an answer that is not { ok }, and a failed read are ApiErrors', async () => {
    const anon = new SupabaseApi(
      createClient('https://auth.hintwise.org', 'anon-key', { ...CLIENT_OPTIONS, auth: { ...CLIENT_OPTIONS.auth, persistSession: false, autoRefreshToken: false, storageKey: 'tps-anon' }, global: { fetch: rest.fetch() } }),
    );
    await expect(anon.groupProgress(group.group_id)).rejects.toBeInstanceOf(ApiError);
    await expect(anon.myGroups()).rejects.toBeInstanceOf(ApiError);
    const broken = new SupabaseApi({ rpc: async () => ({ data: 5, error: null }) });
    await expect(broken.touchVisit()).rejects.toThrow(/unexpected answer/);
  });

  it('reads groups, seasons, puzzles and own solves with named columns', async () => {
    const a = api(A);
    const mine = await a.myGroups();
    expect(mine.groups.map((g) => g.name)).toEqual(['Pool club']);
    expect(Object.keys(mine.groups[0])).not.toContain('join_code');
    const seasons = await a.seasons(group.group_id);
    expect(seasons.map((s) => s.name)).toEqual(['Warm-up']);
    expect(await a.puzzles([])).toEqual([]);
    expect((await a.puzzles(seasons.map((s) => s.id))).map((p) => p.title)).toEqual(['Lantern Row']);
    expect(await a.group(uid(0xdead))).toBeNull();
    expect(await api(B).mySolves(group.season_puzzle_id)).toEqual([]);
    expect(await api(B).joinCodeOf(group.group_id)).toEqual({ ok: false, code: 'not_allowed' });
  });
});

describe('times in the group zone', () => {
  it('shows a known zone by name and an unknown one in UTC with the stored name', () => {
    expect(formatInZone('2027-03-14T16:00:00Z', 'America/Los_Angeles')).toBe('Sun 14 Mar, 09:00 (America/Los_Angeles)');
    expect(knownZone('Nowhere/Atlantis')).toBe(false);
    expect(formatInZone('2027-03-14T16:00:00Z', 'Nowhere/Atlantis')).toBe("Sun 14 Mar, 16:00 (UTC; the group's zone Nowhere/Atlantis is not known to this browser)");
    expect(zoneList()).toContain('UTC');
    expect(zoneList()).toContain('Europe/Madrid');
    expect(typeof browserZone()).toBe('string');
  });
});
