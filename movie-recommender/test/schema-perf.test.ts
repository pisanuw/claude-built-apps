/**
 * AC-60 on a real Postgres (CI: Postgres 17 from .github/actions/postgres, MR_PG_URL; as schema-race.test.ts): with
 * 1,000 candidates (500 well-known titles, 500 seeds) and 500 ratings each, new_for_both answers in under 2 seconds,
 * and in at most 8 times the time it takes with 250 candidates, best of five runs each. Both people's tests pass in
 * the fixture, so both are computed (the slowest path). In CI a missing address fails the test; outside CI it is
 * skipped without one. Each size gets a database of its own, dropped at the end. Every title is invented. R4.1-4:
 * `_test` alone with 1,000 and 4,000 ratings, as the mark cap allows many more than AC-60's 500.
 */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS, S, STAND_IN, uid } from './db';

const URL_ = process.env.MR_PG_URL;
const IN_CI = Boolean(process.env.CI);
const A = uid(1);
const B = uid(2);

describe('the timing test has its Postgres in CI', () => {
  it.runIf(IN_CI)('MR_PG_URL is set (the CI job starts its Postgres and names it)', () => {
    expect(URL_, 'MR_PG_URL is missing: the CI job must start .github/actions/postgres and pass its address').toBeTruthy();
  });
});

/** The fixture for `n` candidates: n / 2 well-known titles and n / 2 seeds; A rates films 1 to 500, B 251 to 750. */
function fixtureSql(n: number): string {
  const half = n / 2;
  // features: 20 genres (liked ones in genres 1 to 10), 600 makers, 2,000 cast, 70 years; liked titles have few votes,
  // so both tests pass; each rated title recommends 20 of the seeds
  const features = (id: string) => `array[(${id} % 20) + 1, ((${id} / 20) % 20) + 21], array[(${id} % 300) + 1, (${id} % 300) + 301],
      array[(${id} % 2000) + 1, ((${id} + 400) % 2000) + 1, ((${id} + 800) % 2000) + 1, ((${id} + 1200) % 2000) + 1, ((${id} + 1600) % 2000) + 1], 1950 + ${id} % 70`;
  return `
    insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, maker_ids, cast_ids, year, vote_count, rec_ids, fetched_at, details_at, runtime)
      select 'movie', g, 'Invented Rated ' || g, 'Invented Rated ' || g, ${features('g')}, case when g % 20 < 10 then g else 100000 + g end,
             array(select 20001 + ((g * 20 + k) % ${half}) from generate_series(0, 19) k), now(), now(), 100
      from generate_series(1, 750) g;
    insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, maker_ids, cast_ids, year, vote_count, well_known, fetched_at, details_at, runtime)
      select 'movie', g, 'Invented Known ' || g, 'Invented Known ' || g, ${features('g')}, 1000000 - g, true, now(), now(), 100
      from generate_series(10001, ${10000 + half}) g;
    insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, maker_ids, cast_ids, year, vote_count, fetched_at, details_at, runtime)
      select 'movie', g, 'Invented Seed ' || g, 'Invented Seed ' || g, ${features('g')}, g, now(), now(), 100
      from generate_series(20001, ${20000 + half}) g;
    insert into ${S}.marks (user_id, media, tmdb_id, seen, rating)
      select '${A}', 'movie', g, true, case when g % 20 < 10 then 3 + g % 2 else 1 + g % 2 end from generate_series(1, 500) g;
    insert into ${S}.marks (user_id, media, tmdb_id, seen, rating)
      select '${B}', 'movie', g, true, case when g % 20 < 10 then 3 + g % 2 else 1 + g % 2 end from generate_series(251, 750) g;`;
}

describe.skipIf(!URL_)('AC-60: new_for_both on a real Postgres', () => {
  const made: string[] = [];
  let admin: pg.Client;
  const clients: pg.Client[] = [];

  async function database(n: number, fixture: (n: number) => string = fixtureSql): Promise<pg.Client> {
    const name = `mr_perf_${n}_${randomUUID().replace(/-/g, '')}`;
    await admin.query(`create database ${name}`);
    made.push(name);
    const u = new URL(URL_!);
    u.pathname = `/${name}`;
    const c = new pg.Client({ connectionString: u.toString() });
    c.on('error', () => undefined);
    await c.connect();
    clients.push(c);
    // the stand-in's roles exist once per server; the rest is per database
    const roles = await c.query(`select count(*)::int as n from pg_roles where rolname in ('anon', 'authenticated')`);
    await c.query(roles.rows[0].n === 2 ? STAND_IN.replace(/create role \w+ nologin;/g, '') : STAND_IN);
    for (const m of MIGRATIONS) await c.query(m);
    await c.query(`insert into auth.users (id, email) values ('${A}', 'a@example.com'), ('${B}', 'b@example.com')`);
    const g = await c.query<{ id: string }>(`insert into ${S}.groups (started_by) values ('${A}') returning id`);
    await c.query(`insert into ${S}.members (user_id, group_id) values ('${A}', $1), ('${B}', $1)`, [g.rows[0].id]);
    await c.query(fixture(n));
    await c.query('analyze');
    return c;
  }

  /** new_for_both as A; the best of five runs, in milliseconds, and the last answer. */
  async function best(c: pg.Client): Promise<{ ms: number; answer: { ready: boolean; tested: boolean; items: unknown[] } }> {
    let ms = Infinity;
    let answer: { ready: boolean; tested: boolean; items: unknown[] } | undefined;
    for (let i = 0; i < 6; i++) {
      await c.query('begin');
      await c.query('set local role authenticated');
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: A, role: 'authenticated' })]);
      const t0 = performance.now();
      const r = await c.query<{ r: { ready: boolean; tested: boolean; items: unknown[] } }>(`select ${S}.new_for_both('movie') as r`);
      const took = performance.now() - t0;
      await c.query('commit');
      // the first run warms the caches and is not counted
      if (i > 0) ms = Math.min(ms, took);
      answer = r.rows[0].r;
    }
    return { ms, answer: answer! };
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ });
    admin.on('error', () => undefined);
    await admin.connect();
  });

  afterAll(async () => {
    for (const c of clients) await c.end().catch(() => undefined);
    for (const name of made) await admin.query(`drop database if exists ${name} with (force)`).catch(() => undefined);
    await admin?.end().catch(() => undefined);
  });

  it('answers in under 2 seconds with 1,000 candidates and 500 ratings each, and in at most 8 times the time with 250', async () => {
    const big = await database(1000);
    const small = await database(250);
    for (const [c, n] of [[big, 1000], [small, 250]] as const) {
      const cands = await c.query<{ n: number }>(`select count(*)::int as n from ${S}._candidates($1, 'movie')`, [A]);
      expect([n, cands.rows[0].n]).toEqual([n, n]);
      const ratings = await c.query<{ who: string; n: number }>(`select user_id::text as who, count(*)::int as n from ${S}.marks group by 1 order by 1`);
      expect(ratings.rows.map((r) => r.n)).toEqual([500, 500]);
    }
    const b = await best(big);
    const s = await best(small);
    // the slowest path: both ready, both tests computed and passing, a full list
    expect(b.answer).toMatchObject({ ready: true, tested: true });
    expect(b.answer.items).toHaveLength(30);
    expect(s.answer).toMatchObject({ ready: true, tested: true });
    console.info(`AC-60: new_for_both best of five: ${b.ms.toFixed(1)} ms with 1,000 candidates, ${s.ms.toFixed(1)} ms with 250 (ratio ${(b.ms / s.ms).toFixed(2)})`);
    expect(b.ms).toBeLessThan(2000);
    expect(b.ms).toBeLessThanOrEqual(8 * s.ms);
  }, 120_000);

  it('R4.1-4: _test grows about with the ratings, not their square: 4,000 ratings in under 2 seconds and at most 8 times 1,000', async () => {
    const big = await database(4000, ratingsSql);
    const small = await database(1000, ratingsSql);
    const time = async (c: pg.Client) => {
      let ms = Infinity;
      let answer: { liked: number; not_liked: number } | undefined;
      for (let i = 0; i < 4; i++) {
        const t0 = performance.now();
        const r = await c.query<{ r: { liked: number; not_liked: number } }>(`select ${S}._test($1, 'movie') as r`, [A]);
        if (i > 0) ms = Math.min(ms, performance.now() - t0);
        answer = r.rows[0].r;
      }
      return { ms, answer: answer! };
    };
    const b = await time(big);
    const s = await time(small);
    expect(b.answer).toMatchObject({ liked: 2000, not_liked: 2000 });
    expect(s.answer).toMatchObject({ liked: 500, not_liked: 500 });
    console.info(`R4.1-4: _test best of three: ${b.ms.toFixed(1)} ms with 4,000 ratings, ${s.ms.toFixed(1)} ms with 1,000 (ratio ${(b.ms / s.ms).toFixed(2)})`);
    expect(b.ms).toBeLessThan(2000);
    expect(b.ms).toBeLessThanOrEqual(8 * s.ms);
  }, 120_000);
});

/** A rates n films, half liked, with the features of the AC-60 fixture (R4.1-4's timing of _test alone). */
function ratingsSql(n: number): string {
  return `
    insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, maker_ids, cast_ids, year, vote_count, rec_ids, fetched_at, details_at, runtime)
      select 'movie', g, 'Invented Rated ' || g, 'Invented Rated ' || g, array[(g % 20) + 1, ((g / 20) % 20) + 21], array[(g % 300) + 1],
             array[(g % 2000) + 1, ((g + 400) % 2000) + 1, ((g + 800) % 2000) + 1], 1950 + g % 70, g % 500,
             array[((g * 7) % ${n}) + 1, ((g * 13) % ${n}) + 1], now(), now(), 100
      from generate_series(1, ${n}) g;
    insert into ${S}.marks (user_id, media, tmdb_id, seen, rating)
      select '${A}', 'movie', g, true, case when g % 2 = 0 then 3 + (g / 2) % 2 else 1 + (g / 2) % 2 end from generate_series(1, ${n}) g;`;
}
