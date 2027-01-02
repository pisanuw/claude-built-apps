/**
 * AC-25, the files themselves: every migration (0001_init.sql to 0005_show_each_other.sql) applies a second time, in order; section 5's tables row by row (columns, bounds, policies); row
 * level security on every table; every security definer function fixes search_path; the exact set of functions each
 * role can execute, the helpers for none (S3-2); a signed-in stranger sees no row; deleting a person removes every row
 * of theirs; the caps (10,000 marks, 100 items, 50,000 titles). The functions' answers are in schema-pair.test.ts and
 * schema-marks.test.ts, the races on a real Postgres in schema-race.test.ts.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { failure, MIGRATION_FILES, MIGRATIONS, pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);
const C = uid(3);
let d: Db;

const TABLES = ['groups', 'invitations', 'marks', 'members', 'people', 'titles', 'together'];
/** The contract's rows for milestone 1 (section 5, "Function contract"), with their argument types. */
const CONTRACT: Record<string, string> = {
  touch_person: '',
  my_status: '',
  start_group: 'p_me uuid',
  create_invite: 'p_me uuid',
  preview_invite: 'p_code text',
  accept_invite: 'p_me uuid, p_code text',
  leave_group: 'p_me uuid',
  remove_partner: 'p_me uuid',
  set_marks: 'p_me uuid, p_items jsonb',
  tap_marks: 'p_me uuid, p_items jsonb',
  my_marks: 'p_keys jsonb',
  next_to_rate: 'p_media text, p_limit integer',
  both_liked: 'p_media text, p_offset integer, p_limit integer, p_language text',
  admin_users: '',
  // milestone 2
  delete_my_data: 'p_me uuid, p_confirm text',
  unset_marks: 'p_me uuid, p_keys jsonb',
  save_titles: 'p_me uuid, p_items jsonb',
  set_private: 'p_me uuid, p_media text, p_id integer, p_private boolean',
  my_ratings: 'p_media text, p_rating integer, p_language text, p_offset integer, p_limit integer',
  // replaced in 0005 with the partner's key the page shows (D-116, DEVIATION)
  set_sharing: 'p_me uuid, p_titles boolean, p_loved boolean, p_partner text',
  other_rated: 'p_media text, p_from_year integer, p_to_year integer, p_language text',
  export_my_data: '',
  purge_stale_titles: '',
  // milestone 3
  import_marks: 'p_me uuid, p_items jsonb',
  set_together: 'p_me uuid, p_media text, p_id integer, p_on boolean',
  answer_together: 'p_me uuid, p_media text, p_id integer, p_seen boolean',
  // milestone 4
  missing_details: 'p_skip jsonb',
  my_seeds: 'p_media text',
  new_for_both: 'p_media text',
  test_suggestions: 'p_media text',
  // milestone 5
  set_intent: 'p_me uuid, p_media text, p_id integer, p_intent text, p_title jsonb',
  show_lists: 'p_media text, p_offset integer, p_limit integer',
  disagreements: 'p_media text, p_offset integer, p_limit integer',
};

async function clean() {
  await d.db.exec(`delete from ${S}.together; delete from ${S}.marks; delete from ${S}.invitations; delete from ${S}.members;
    delete from ${S}.groups; delete from ${S}.people; delete from ${S}.titles; delete from platform.admins; delete from platform.profiles; delete from auth.users`);
}
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('AC-25: the file', () => {
  it('holds one file per milestone so far, and every file applies a second time, in order, without an error', async () => {
    expect(MIGRATION_FILES).toEqual(['0001_init.sql', '0002_rate_fast.sql', '0003_imports.sql', '0004_new_for_both.sql', '0005_show_each_other.sql']);
    for (let round = 0; round < 2; round++) for (const m of MIGRATIONS) await expect(d.db.exec(m)).resolves.toBeDefined();
  });

  it('creates, alters, grants and writes only in app_movie_recommender, with no extension and no isolation setting', () => {
    for (const file of MIGRATIONS) {
    const code = file.replace(/--[^\n]*/g, '').replace(/'(?:[^']|'')*'/g, "''");
    expect(code).not.toMatch(/create\s+extension/i);
    expect(code).not.toMatch(/isolation|default_transaction/i);
    for (const st of code.split(';').map((s) => s.trim()).filter(Boolean)) {
      if (/^(create|alter|drop|grant|revoke|comment)\b/i.test(st)) expect(st).toMatch(/app_movie_recommender/);
    }
    for (const m of code.matchAll(/\b(insert\s+into|update|delete\s+from|truncate)\s+([a-z_."]+)/gi)) {
      if (/^(set|of|the|on|to)$/i.test(m[2])) continue;
      expect([m[0], m[2].startsWith('app_movie_recommender.')]).toEqual([m[0], true]);
    }
    expect(code).not.toMatch(/\bpublic\./i);
    // realtime is not enabled
    expect(code).not.toMatch(/supabase_realtime|publication/i);
    }
  });

  it('has every table of section 5, each with row level security on', async () => {
    const got = await d.su<{ relname: string; rls: boolean }>(
      `select c.relname, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r' order by 1`, [S]);
    expect(got.map((r) => r.relname)).toEqual(TABLES);
    expect(got.every((r) => r.rls)).toBe(true);
  });

  it('has the columns of section 5, table by table', async () => {
    const cols = await d.su<{ t: string; c: string; type: string; nn: string; def: string | null }>(
      `select table_name as t, column_name as c, data_type as type, is_nullable as nn, column_default as def
       from information_schema.columns where table_schema = $1 order by table_name, ordinal_position`, [S]);
    const of = (t: string) => cols.filter((c) => c.t === t).map((c) => `${c.c} ${c.type}${c.nn === 'NO' ? ' not null' : ''}`);
    expect(of('people')).toEqual(['user_id uuid not null', 'first_seen timestamp with time zone not null', 'last_seen timestamp with time zone not null']);
    expect(of('groups')).toEqual(['id uuid not null', 'started_by uuid not null', 'max_members integer not null', 'created_at timestamp with time zone not null']);
    expect(of('members')).toEqual(['user_id uuid not null', 'group_id uuid not null', 'joined_at timestamp with time zone not null', 'share_titles boolean not null', 'share_loved boolean not null', 'partner_key uuid not null']);
    expect(of('invitations')).toEqual(['group_id uuid not null', 'user_id uuid not null', 'code_hash text not null', 'created_at timestamp with time zone not null', 'expires_at timestamp with time zone not null']);
    expect(of('marks')).toEqual([
      'user_id uuid not null', 'media text not null', 'tmdb_id integer not null', 'seen boolean not null', 'rating smallint', 'skipped boolean not null',
      'intent text', 'private boolean not null', 'together_answered boolean not null', 'source text not null', 'episodes integer',
      'created_at timestamp with time zone not null', 'updated_at timestamp with time zone not null',
    ]);
    expect(of('together')).toEqual(['user_id uuid not null', 'with_user uuid not null', 'media text not null', 'tmdb_id integer not null', 'created_at timestamp with time zone not null']);
    expect(of('titles')).toEqual([
      'media text not null', 'tmdb_id integer not null', 'name text', 'original_name text', 'year integer', 'poster_path text', 'language text', 'genre_ids ARRAY',
      'vote_count integer', 'well_known boolean not null', 'fetched_at timestamp with time zone', 'runtime integer', 'maker_ids ARRAY', 'cast_ids ARRAY', 'rec_ids ARRAY',
      'details_at timestamp with time zone', 'provider_ids ARRAY', 'providers_at timestamp with time zone',
    ]);
    const def = (t: string, c: string) => cols.find((x) => x.t === t && x.c === c)?.def;
    expect(def('groups', 'max_members')).toBe('2');
    expect(def('members', 'share_titles')).toBe('false');
    expect(def('members', 'share_loved')).toBe('false');
    expect(def('marks', 'private')).toBe('false');
    expect(def('marks', 'together_answered')).toBe('false');
    expect(def('marks', 'source')).toMatch(/'tap'/);
  });

  it('has the keys and references of section 5: every person column cascades from auth.users', async () => {
    const pk = await d.su<{ t: string; cols: string }>(
      `select tc.table_name as t, string_agg(k.column_name, ',' order by k.ordinal_position) as cols from information_schema.table_constraints tc
       join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name and k.table_schema = tc.table_schema
       where tc.table_schema = $1 and tc.constraint_type = 'PRIMARY KEY' group by tc.table_name order by 1`, [S]);
    expect(Object.fromEntries(pk.map((r) => [r.t, r.cols]))).toEqual({
      groups: 'id', invitations: 'group_id', marks: 'user_id,media,tmdb_id', members: 'user_id', people: 'user_id', titles: 'media,tmdb_id', together: 'user_id,media,tmdb_id',
    });
    const fks = await d.su<{ t: string; c: string; ref: string; del: string }>(
      `select cl.relname as t, a.attname as c, rc.relname as ref, con.confdeltype as del
       from pg_constraint con join pg_class cl on cl.oid = con.conrelid join pg_namespace n on n.oid = cl.relnamespace
       join pg_class rc on rc.oid = con.confrelid cross join lateral unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k
       where n.nspname = $1 and con.contype = 'f' and rc.relname = 'users' order by 1, 2`, [S]);
    expect(fks.map((f) => `${f.t}.${f.c} ${f.del}`)).toEqual([
      'groups.started_by c', 'invitations.user_id c', 'marks.user_id c', 'members.user_id c', 'people.user_id c', 'together.user_id c', 'together.with_user c',
    ]);
    expect(await count(`select count(*) as n from pg_constraint where conrelid = '${S}.groups'::regclass and contype = 'u'`)).toBe(1);
    expect(await count(`select count(*) as n from pg_constraint where conrelid = '${S}.invitations'::regclass and contype = 'u'`)).toBe(1);
  });

  it('keeps every bound of section 5 in the table itself', async () => {
    await d.addUser(A);
    const bad = async (sql: string) => expect(await failure(d.su(sql))).toMatch(/^23514 /);
    await bad(`insert into ${S}.groups (started_by, max_members) values ('${A}', 1)`);
    await bad(`insert into ${S}.groups (started_by, max_members) values ('${A}', 9)`);
    const mark = (cols: string) => `insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, skipped, source, episodes, intent) values ('${A}', ${cols})`;
    await bad(mark(`'film', 1, true, null, false, 'tap', null, null`));
    await bad(mark(`'movie', 0, true, null, false, 'tap', null, null`));
    await bad(mark(`'movie', 1, true, 5, false, 'tap', null, null`));
    await bad(mark(`'movie', 1, true, 0, false, 'tap', null, null`));
    await bad(mark(`'movie', 1, false, 3, false, 'tap', null, null`)); // a rating only when seen
    await bad(mark(`'movie', 1, true, 3, true, 'tap', null, null`)); // "Can't remember" is not a rating
    await bad(mark(`'movie', 1, false, null, true, 'tap', null, null`));
    await bad(mark(`'movie', 1, true, null, false, 'imdb', null, null`));
    await bad(mark(`'movie', 1, true, null, false, 'tap', 100001, null`));
    await bad(mark(`'movie', 1, true, null, false, 'tap', -1, null`));
    await bad(mark(`'movie', 1, true, null, false, 'tap', null, 'maybe'`));
    await d.su(mark(`'tv', 1, true, 4, false, 'netflix', 100000, 'want'`));
    const title = (cols: string, vals: string) => `insert into ${S}.titles (media, tmdb_id, ${cols}) values ('movie', 7, ${vals})`;
    await bad(title('name', `'${'x'.repeat(301)}'`));
    await bad(title('name', `''`));
    await bad(title('original_name', `'${'x'.repeat(301)}'`));
    await bad(title('year', '1869'));
    await bad(title('year', '2101'));
    await bad(title('poster_path', `'x.jpg'`));
    await bad(title('poster_path', `'/a b.jpg'`));
    await bad(title('poster_path', `'/${'a'.repeat(97)}.jpg'`));
    await bad(title('language', `'eng'`));
    await bad(title('genre_ids', `'{${Array.from({ length: 11 }, (_, i) => i + 1).join(',')}}'`));
    await bad(title('vote_count', '-1'));
    await bad(title('maker_ids', `'{1,2,3,4,5,6,7,8,9,10,11}'`));
    await bad(title('cast_ids', `'{1,2,3,4,5,6}'`));
    await bad(title('rec_ids', `'{${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}}'`));
    await bad(title('provider_ids', `'{${Array.from({ length: 21 }, (_, i) => i + 1).join(',')}}'`));
    await d.su(title('name, original_name, year, poster_path, language, genre_ids, vote_count', `'${'x'.repeat(300)}', 'y', 1870, '/${'a'.repeat(95)}.jpg', 'fr', '{1,2,3,4,5,6,7,8,9,10}', 0`));
    // together: at most one per own mark, and only on a mark of the person's own
    await d.addUser(B);
    expect(await failure(d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ('${A}', '${B}', 'movie', 99)`))).toMatch(/^23503 /);
  });

  it('has the policies of section 5: own rows, reads only, on people, members and marks; none on the other four', async () => {
    const pol = await d.su<{ t: string; cmd: string; roles: string; q: string }>(
      `select tablename as t, cmd, roles::text as roles, qual as q from pg_policies where schemaname = $1 order by 1`, [S]);
    expect(pol.map((p) => `${p.t} ${p.cmd} ${p.roles}`)).toEqual(['marks SELECT {authenticated}', 'members SELECT {authenticated}', 'people SELECT {authenticated}']);
    for (const p of pol) expect(p.q).toMatch(/user_id = \( SELECT auth\.uid\(\)/);
  });
});

describe('AC-25 and S3-2: grants', () => {
  it('gives anon nothing on any table, and authenticated select on its three own-row tables only', async () => {
    for (const t of TABLES)
      for (const p of ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) {
        expect([t, p, 'anon', await count(`select count(*) filter (where has_table_privilege('anon', $1, $2)) as n`, [`${S}.${t}`, p])]).toEqual([t, p, 'anon', 0]);
        const want = p === 'select' && ['people', 'members', 'marks'].includes(t) ? 1 : 0;
        expect([t, p, await count(`select count(*) filter (where has_table_privilege('authenticated', $1, $2)) as n`, [`${S}.${t}`, p])]).toEqual([t, p, want]);
      }
    expect(await count(`select count(*) as n from information_schema.column_privileges where grantee in ('anon', 'PUBLIC') and table_schema = $1`, [S])).toBe(0);
    // anon may use the schema only to run purge_stale_titles (0002; its grants are checked below)
    expect(await count(`select count(*) filter (where has_schema_privilege('anon', $1, 'usage')) as n`, [S])).toBe(1);
  });

  it('lets each role execute exactly the contract rows of milestones 1 to 5: none for public, anon only purge_stale_titles, the helpers for nobody', async () => {
    const fns = await d.su<{ name: string; args: string; pub: boolean; anon: boolean; authn: boolean; definer: boolean; config: string[] | null; vol: string }>(
      `select p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
         coalesce(p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'), true) as pub,
         has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authn,
         p.prosecdef as definer, p.proconfig as config, p.provolatile as vol
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by 1`, [S]);
    const exec = fns.filter((f) => f.authn).map((f) => f.name).sort();
    expect(exec).toEqual(Object.keys(CONTRACT).sort());
    for (const f of fns) {
      expect([f.name, 'public', f.pub]).toEqual([f.name, 'public', false]);
      expect([f.name, 'anon', f.anon]).toEqual([f.name, 'anon', f.name === 'purge_stale_titles']);
      if (CONTRACT[f.name] !== undefined) {
        expect([f.name, f.args]).toEqual([f.name, CONTRACT[f.name]]);
        expect([f.name, f.definer]).toEqual([f.name, true]);
      } else {
        // a helper: its name starts with an underscore, and nobody may run it
        expect([f.name, f.name.startsWith('_'), f.authn]).toEqual([f.name, true, false]);
      }
      // every function, definer or not, fixes an empty search_path
      expect([f.name, f.config]).toEqual([f.name, ['search_path=""']]);
    }
    // the mark helper in particular (S3-2)
    expect(fns.find((f) => f.name === '_claim_marks')).toMatchObject({ pub: false, anon: false, authn: false });
    // every function that writes is volatile, so each statement after a lock sees the rows committed before it
    for (const w of ['touch_person', 'start_group', 'create_invite', 'accept_invite', 'leave_group', 'remove_partner', 'set_marks', 'tap_marks', '_claim_marks', '_save_listings', '_lock_person', '_lock_catalog',
      'delete_my_data', 'unset_marks', 'save_titles', 'set_private', 'set_sharing', 'purge_stale_titles', 'import_marks', 'set_together', 'answer_together', 'set_intent'])
      expect([w, fns.find((f) => f.name === w)?.vol]).toEqual([w, 'v']);
  });

  it('refuses a helper called directly by a signed-in person, and every function but purge_stale_titles to anon', async () => {
    await pairUp(d, A, B);
    expect(await failure(d.as(A, `select ${S}._claim_marks($1, '[]'::jsonb)`, [B]))).toMatch(/^42501 permission denied/);
    expect(await failure(d.as(A, `select ${S}._partner_of($1)`, [A]))).toMatch(/^42501 /);
    expect(await failure(d.as(A, `select ${S}._save_listings('[]'::jsonb)`))).toMatch(/^42501 /);
    expect(await failure(d.as(A, `select ${S}._sharing_partner($1)`, [A]))).toMatch(/^42501 /);
    expect(await failure(d.as(A, `select ${S}._partner_key($1)`, [B]))).toMatch(/^42501 /);
    expect(await failure(d.as(A, `select * from ${S}._open_questions($1, 'movie')`, [B]))).toMatch(/^42501 /);
    expect(await failure(d.as(A, `select ${S}._valid_imports('[]'::jsonb)`))).toMatch(/^42501 /);
    for (const fn of Object.keys(CONTRACT).filter((f) => f !== 'purge_stale_titles')) {
      const n = CONTRACT[fn] ? CONTRACT[fn].split(',').length : 0;
      expect([fn, await failure(d.as(null, `select ${S}.${fn}(${Array.from({ length: n }, () => 'null').join(', ')})`))]).toEqual([fn, expect.stringMatching(/^42501 /)]);
    }
    // the scheduled purge runs as anon, and gets {ok: true} only (CR-14)
    expect(await d.rpc(null, 'purge_stale_titles')).toEqual({ ok: true });
  });

  it('raises 42501 in every function for a caller with no person, even with the grant', async () => {
    await d.db.exec(`grant usage on schema ${S} to anon; grant execute on all functions in schema ${S} to anon`);
    try {
      for (const fn of Object.keys(CONTRACT).filter((f) => f !== 'purge_stale_titles')) {
        const n = CONTRACT[fn] ? CONTRACT[fn].split(',').length : 0;
        expect([fn, await failure(d.as(null, `select ${S}.${fn}(${Array.from({ length: n }, () => 'null').join(', ')})`))]).toEqual([fn, '42501 not signed in']);
      }
    } finally {
      // back to the grants of the migrations: anon runs purge_stale_titles only
      await d.db.exec(`revoke all on all functions in schema ${S} from anon; grant execute on function ${S}.purge_stale_titles() to anon`);
    }
  });
});

describe('AC-25: a signed-in stranger, and deleting a person', () => {
  async function fill() {
    await pairUp(d, A, B);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }, { media: 'tv', id: 2, seen: true, title: titleItem(2) }]]);
    await d.rpc(B, 'set_marks', [B, [{ media: 'movie', id: 1, seen: true, rating: 4, skipped: false, title: null }]]);
    await d.rpc(A, 'touch_person');
    await d.rpc(B, 'touch_person');
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1), ($2, $1, 'movie', 1)`, [A, B]);
    await d.su(`update ${S}.groups set max_members = 3`);
    await d.rpc(A, 'create_invite', [A]);
  }

  it('shows a signed-in stranger no row of any table it can read, and refuses the rest', async () => {
    await fill();
    await d.addUser(C);
    for (const t of ['people', 'members', 'marks']) expect([t, (await d.as(C, `select * from ${S}.${t}`)).length]).toEqual([t, 0]);
    for (const t of ['groups', 'invitations', 'together', 'titles']) expect([t, await failure(d.as(C, `select * from ${S}.${t}`))]).toEqual([t, expect.stringMatching(/^42501 /)]);
    // members see their own rows only
    expect((await d.as<{ user_id: string }>(A, `select user_id from ${S}.marks`)).every((r) => r.user_id === A)).toBe(true);
    expect((await d.as<{ user_id: string }>(B, `select user_id from ${S}.members`)).map((r) => r.user_id)).toEqual([B]);
  });

  it('removes every row of a person deleted from auth.users; the starter takes the group with them', async () => {
    await fill();
    const of = async (who: string) =>
      count(`select (select count(*) from ${S}.people where user_id = $1) + (select count(*) from ${S}.members where user_id = $1)
        + (select count(*) from ${S}.marks where user_id = $1) + (select count(*) from ${S}.together where user_id = $1 or with_user = $1)
        + (select count(*) from ${S}.groups where started_by = $1) + (select count(*) from ${S}.invitations where user_id = $1) as n`, [who]);
    expect(await of(B)).toBeGreaterThan(0);
    await d.su('delete from auth.users where id = $1', [B]);
    expect(await of(B)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(1);
    expect(await of(A)).toBeGreaterThan(0);
    await d.su('delete from auth.users where id = $1', [A]);
    expect(await of(A)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.invitations`)).toBe(0);
    // the shared cache holds no person, so it stays
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(2);
  });
});

describe('AC-25: the caps', () => {
  const items = (n: number, from = 1, seen = true) => Array.from({ length: n }, (_, i) => ({ media: 'movie', id: from + i, seen, title: null }));
  const setItems = (n: number, from = 1) => Array.from({ length: n }, (_, i) => ({ media: 'movie', id: from + i, seen: true, rating: null, skipped: false, title: null }));
  const marksOf = (who: string) => count(`select count(*) as n from ${S}.marks where user_id = $1`, [who]);
  const give = (who: string, n: number, media = 'tv') => d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, $2, g, true from generate_series(1, $3) g`, [who, media, n]);

  it('refuses a batch of more than 100 items as bad_input, and takes 100', async () => {
    await pairUp(d, A, B);
    expect(await d.rpc(A, 'set_marks', [A, setItems(101)])).toEqual({ ok: false, error: 'bad_input' });
    expect(await d.rpc(A, 'tap_marks', [A, items(101)])).toEqual({ ok: false, error: 'bad_input' });
    expect(await marksOf(A)).toBe(0);
    expect(await d.rpc(A, 'set_marks', [A, setItems(100)])).toEqual({ ok: true, saved: 100 });
    expect(await d.rpc(A, 'tap_marks', [A, items(100, 101)])).toEqual({ ok: true, saved: 100 });
    expect(await marksOf(A)).toBe(200);
  });

  it('holds a person at 10,000 marks: too_many writes nothing, repeats of held rows still pass at the cap', async () => {
    await pairUp(d, A, B);
    await give(A, 9990);
    // a tap batch of 20 that would take A past 10,000 writes nothing, not even its first 10 rows or its titles
    const twenty = items(20).map((x, i) => ({ ...x, seen: i % 2 === 0, title: titleItem(i + 1) }));
    expect(await d.rpc(A, 'tap_marks', [A, twenty])).toEqual({ ok: false, error: 'too_many' });
    expect(await marksOf(A)).toBe(9990);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(0);
    expect(await d.rpc(A, 'set_marks', [A, setItems(11)])).toEqual({ ok: false, error: 'too_many' });
    expect(await marksOf(A)).toBe(9990);
    // exactly to the cap
    expect(await d.rpc(A, 'tap_marks', [A, items(10)])).toEqual({ ok: true, saved: 10 });
    expect(await marksOf(A)).toBe(10000);
    expect(await d.rpc(A, 'tap_marks', [A, items(1, 500)])).toEqual({ ok: false, error: 'too_many' });
    expect(await d.rpc(A, 'set_marks', [A, setItems(1, 500)])).toEqual({ ok: false, error: 'too_many' });
    // rows already held are no new rows: changing them at the cap passes
    expect(await d.rpc(A, 'set_marks', [A, [{ media: 'tv', id: 5, seen: true, rating: 4, skipped: false, title: null }]])).toEqual({ ok: true, saved: 1 });
    expect(await d.rpc(A, 'tap_marks', [A, items(10)])).toEqual({ ok: true, saved: 10 });
    // another person is not counted with A
    expect(await d.rpc(B, 'tap_marks', [B, items(20)])).toEqual({ ok: true, saved: 20 });
  });

  it('holds the shared cache at 50,000 titles: catalog_full writes nothing', async () => {
    await pairUp(d, A, B);
    await d.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, fetched_at) select 'tv', g, 'T', 'T', now() from generate_series(1, 49999) g`);
    // each of them marked by someone (listings no one refers to are cleared at a full catalog: R2.2-3)
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, false from generate_series(1, 49999) g`, [B]);
    const two = [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }, { media: 'movie', id: 2, seen: false, title: titleItem(2) }];
    expect(await d.rpc(A, 'tap_marks', [A, two])).toEqual({ ok: false, error: 'catalog_full' });
    expect(await d.rpc(A, 'set_marks', [A, two.map((x) => ({ ...x, rating: null, skipped: false }))])).toEqual({ ok: false, error: 'catalog_full' });
    expect(await marksOf(A)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(49999);
    // one more fits; a title already stored is no new row, and a batch without titles is not counted
    expect(await d.rpc(A, 'tap_marks', [A, two.slice(0, 1)])).toEqual({ ok: true, saved: 1 });
    expect(await d.rpc(A, 'tap_marks', [A, [{ media: 'tv', id: 3, seen: true, title: titleItem(3) }]])).toEqual({ ok: true, saved: 1 });
    expect(await d.rpc(A, 'tap_marks', [A, items(3, 10)])).toEqual({ ok: true, saved: 3 });
    expect(await count(`select count(*) as n from ${S}.titles`)).toBe(50000);
  });
});
