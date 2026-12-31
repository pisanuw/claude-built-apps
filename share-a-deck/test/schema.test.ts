/**
 * Migration 0001 in a real Postgres (PGlite) with Supabase's stand-ins (test/db.ts): AC-10 to AC-14, AC-16 to AC-18,
 * and the numbers of src/core/limits.ts at each limit and one past it. AC-14's three reports at once on separate
 * connections are in test/schema-race.test.ts; AC-15's parity with the page's check in test/kidsafe-parity.test.ts.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DECK_LIMIT_SENTENCE, LIMITS } from '../src/core/limits';
import { cards, failure, MIGRATION, S, startDb, uid, type Db } from './db';

type Answer = Record<string, unknown> & { ok?: boolean; code?: string };
let d: Db;
let next = 0x100;
const person = async (adult = true) => {
  const id = uid(next++);
  if (adult) await d.adult(id);
  else await d.addUser(id);
  return id;
};
const deckRow = async (id: string) => (await d.su<Record<string, unknown>>(`select * from ${S}.decks where id = $1`, [id]))[0];
const reporterId = (n: number) => n.toString(16).padStart(32, 'a');
/** A shared deck of `owner`'s (a new adult when none is given) and its code. */
const sharedDeck = async (owner?: string, deck: Parameters<Db['insertDeck']>[1] = {}) => {
  const o = owner ?? (await person());
  const id = await d.insertDeck(o, deck);
  const r = await d.rpc<Answer>(o, 'share_deck', [id]);
  expect(r.ok).toBe(true);
  return { owner: o, id, code: r.share_code as string };
};

beforeAll(async () => {
  d = await startDb();
}, 60_000);

describe('AC-10 the schema, its grants and its functions', () => {
  it('applies a second time without an error', async () => {
    await expect(d.db.exec(MIGRATION)).resolves.toBeDefined();
    const terms = await d.su<{ n: number }>(`select count(*)::int as n from ${S}.blocked_terms`);
    expect(terms[0].n).toBeGreaterThan(300);
  });

  it('creates the four tables of section 5 with row level security on and not forced', async () => {
    const rows = await d.su<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = $1 and c.relkind = 'r' order by c.relname`,
      [S],
    );
    expect(rows.map((r) => r.relname)).toEqual(['blocked_terms', 'decks', 'people', 'reports']);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true);
      expect(r.relforcerowsecurity, r.relname).toBe(false);
    }
  });

  it('gives anon no privilege on any table or column', async () => {
    const t = await d.su<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where n.nspname = $1 and c.relkind = 'r' and has_table_privilege('anon', c.oid, p)`,
      [S],
    );
    expect(t[0].n).toBe(0);
    const cols = await d.su<{ n: number }>(
      `select count(*)::int as n from information_schema.column_privileges where table_schema = $1 and grantee in ('anon', 'PUBLIC')`,
      [S],
    );
    expect(cols[0].n).toBe(0);
    expect(await failure(d.as(null, `select * from ${S}.decks`))).toMatch(/^42501/);
    expect(await failure(d.as(null, `select * from ${S}.people`))).toMatch(/^42501/);
  });

  it('lists each function with exactly the roles that may execute it, as section 5 does', async () => {
    const rows = await d.su<{ fn: string; anon: boolean; auth: boolean; definer: boolean; config: string[] | null }>(
      `select p.proname as fn, has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth, p.prosecdef as definer, p.proconfig as config
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = $1 order by p.proname`,
      [S],
    );
    const roles = Object.fromEntries(rows.map((r) => [r.fn, r.anon ? 'anon, authenticated' : r.auth ? 'authenticated' : 'none']));
    const both = ['count_play', 'report_deck', 'shared_deck'];
    const signedIn = ['check_deck', 'confirm_adult', 'copy_shared_deck', 'delete_my_data', 'export_my_data', 'share_deck', 'touch_person', 'unshare_deck'];
    const admin = [
      'admin_add_blocked_term', 'admin_block_sharing', 'admin_deck', 'admin_delete_deck', 'admin_dismiss_reports', 'admin_hide_deck',
      'admin_remove_blocked_term', 'admin_reports', 'admin_restore_deck', 'admin_stats', 'admin_unblock_sharing', 'admin_users',
    ];
    // Section 5's helpers, the normaliser's steps and code_bytes (D-8), and the trigger function.
    const none = ['code_bytes', 'decks_guard', 'is_admin', 'kid_allow', 'kid_haystack', 'kid_plain', 'kid_words', 'new_code', 'require_admin', 'require_user', 'valid_cards'];
    const expected = Object.fromEntries([
      ...both.map((f) => [f, 'anon, authenticated']),
      ...[...signedIn, ...admin].map((f) => [f, 'authenticated']),
      ...none.map((f) => [f, 'none']),
    ]);
    expect(roles).toEqual(expected);
    for (const r of rows) {
      if (r.fn === 'decks_guard') {
        expect(r.definer, 'decks_guard runs as the caller').toBe(false);
        continue;
      }
      expect(r.definer, r.fn).toBe(true);
      expect(r.config, r.fn).toEqual(['search_path=""']);
    }
  });

  it("a signed-out call of a signed-in function is refused by Postgres' permission check", async () => {
    expect(await failure(d.rpc(null, 'touch_person'))).toMatch(/^42501 permission denied for function touch_person/);
    expect(await failure(d.rpc(null, 'check_deck', ['a', 'b', '[]']))).toMatch(/^42501/);
  });
});

describe('AC-11 an owner writes decks through the Data API', () => {
  it('A selects, inserts, updates and deletes only their own decks; B and anon see none of them', async () => {
    const A = await person();
    const B = await person();
    const id = await d.insertDeck(A, { title: 'Mine' });
    expect((await d.as(A, `select id from ${S}.decks`)).map((r) => r.id)).toEqual([id]);
    expect(await d.as(B, `select id from ${S}.decks where id = $1`, [id])).toEqual([]);
    expect(await failure(d.as(null, `select id from ${S}.decks`))).toMatch(/^42501/);
    expect(await d.as(B, `update ${S}.decks set title = 'Taken' where id = $1 returning id`, [id])).toEqual([]);
    expect(await d.as(B, `delete from ${S}.decks where id = $1 returning id`, [id])).toEqual([]);
    expect((await deckRow(id)).title).toBe('Mine');
    expect(await d.as(A, `update ${S}.decks set title = 'Ours' where id = $1 returning title`, [id])).toEqual([{ title: 'Ours' }]);
    expect(await d.as(A, `delete from ${S}.decks where id = $1 returning id`, [id])).toEqual([{ id }]);
  });

  it("refuses an owner's insert that sets a column only the functions write, or another person's user_id", async () => {
    const A = await person();
    const B = await person();
    const base = `insert into ${S}.decks (title, cards, source`;
    const vals = `values ('T', '[]', 'typed'`;
    const cases: [string, string, unknown][] = [
      ['status', `'hidden'`, 'status'],
      ['hidden_reason', `'admin'`, 'hidden_reason'],
      ['share_code', `'abcdefghjkmn'`, 'share_code'],
      ['shared_at', 'now()', 'shared_at'],
      ['plays', '5', 'plays'],
      ['last_played_at', 'now()', 'last_played_at'],
      ['created_at', `now() - interval '1 day'`, 'created_at'],
      ['user_id', `'${B}'`, 'user_id'],
    ];
    for (const [col, val, detail] of cases) {
      expect(await failure(d.as(A, `${base}, ${col}) ${vals}, ${val})`)), col).toBe(`P0001 read_only_column | ${detail}`);
    }
    expect(await d.as(A, `select id from ${S}.decks`)).toEqual([]);
  });

  it("refuses an owner's update of those columns, and keeps created_at the database's", async () => {
    const A = await person();
    const B = await person();
    const id = await d.insertDeck(A);
    const before = await deckRow(id);
    const cases: [string, string][] = [
      ['status', `'hidden'`],
      ['hidden_reason', `'admin'`],
      ['share_code', `'abcdefghjkmn'`],
      ['shared_at', 'now()'],
      ['plays', '7'],
      ['last_played_at', 'now()'],
      ['created_at', `now() - interval '1 day'`],
      ['user_id', `'${B}'`],
      ['id', 'gen_random_uuid()'],
    ];
    for (const [col, val] of cases) {
      expect(await failure(d.as(A, `update ${S}.decks set ${col} = ${val} where id = $1`, [id])), col).toBe(`P0001 read_only_column | ${col}`);
    }
    expect(await deckRow(id)).toEqual(before);
    // R1.1-2's nearest case: the same update that sets id to itself, with a title change, passes.
    expect(await d.as(A, `update ${S}.decks set id = id, title = 'Kept' where id = $1 returning id`, [id])).toEqual([{ id }]);
  });

  it('refuses an insert by a person who has not confirmed, or who has no people row', async () => {
    const noRow = await person(false);
    expect(await failure(d.insertDeck(noRow))).toBe('P0001 adult_not_confirmed');
    const touched = await person(false);
    await d.rpc(touched, 'touch_person');
    expect(await failure(d.insertDeck(touched))).toBe('P0001 adult_not_confirmed');
    await d.rpc(touched, 'confirm_adult');
    expect(await failure(d.insertDeck(touched))).toBe('no error');
  });

  it(`takes ${LIMITS.decksPerPerson} decks and refuses the next with the sentence`, async () => {
    const A = await person();
    for (let i = 0; i < LIMITS.decksPerPerson; i++) await d.insertDeck(A, { title: `D${i}` });
    expect(await failure(d.insertDeck(A))).toBe(`P0001 ${DECK_LIMIT_SENTENCE}`);
    expect(DECK_LIMIT_SENTENCE).toBe('You have 50 saved decks. Delete one to save another.');
    const B = await person();
    expect(await failure(d.insertDeck(B))).toBe('no error');
  });

  it('checks the cards, the title, the topic and the source at their limits and one past them', async () => {
    const A = await person();
    const ok = async (deck: Parameters<Db['insertDeck']>[1]) => failure(d.insertDeck(A, deck));
    const long = (n: number) => 'x'.repeat(n);
    expect(await ok({ cards: cards(LIMITS.cardsPerDeck) })).toBe('no error');
    expect(await ok({ cards: cards(LIMITS.cardsPerDeck + 1) })).toMatch(/^(P0001 bad_deck \| Cards|23514)/);
    expect(await ok({ cards: [{ t: long(LIMITS.cardText), h: long(LIMITS.hintText) }] })).toBe('no error');
    expect(await ok({ cards: [{ t: 'ok' }, { t: long(LIMITS.cardText + 1) }] })).toBe('P0001 bad_deck | Card 2');
    expect(await ok({ cards: [{ t: 'ok' }, { t: 'ok', h: long(LIMITS.hintText + 1) }] })).toBe("P0001 bad_deck | Card 2's clue");
    expect(await ok({ cards: [{ t: '' }] })).toBe('P0001 bad_deck | Card 1');
    expect(await ok({ cards: [{ t: '   ' }] })).toBe('P0001 bad_deck | Card 1');
    expect(await ok({ cards: ['plain' as unknown as { t: string }] })).toBe('P0001 bad_deck | Card 1');
    expect(await ok({ cards: [{ t: 3 as unknown as string }] })).toBe('P0001 bad_deck | Card 1');
    expect(await ok({ cards: [{ t: 'ok', x: 1 } as unknown as { t: string }] })).toBe('P0001 bad_deck | Card 1');
    expect(await ok({ cards: [{ t: 'ok', h: 5 as unknown as string }] })).toBe("P0001 bad_deck | Card 1's clue");
    expect(await ok({ title: long(LIMITS.deckTitle) })).toBe('no error');
    expect(await ok({ title: long(LIMITS.deckTitle + 1) })).toMatch(/^(P0001 bad_deck \| Title|23514)/);
    expect(await ok({ title: '' })).toMatch(/^(P0001 bad_deck \| Title|23514)/);
    expect(await ok({ title: '  ' })).toBe('P0001 bad_deck | Title');
    expect(await ok({ topic: long(LIMITS.topicNote) })).toBe('no error');
    expect(await ok({ topic: long(LIMITS.topicNote + 1) })).toMatch(/^(P0001 bad_deck \| Topic note|23514)/);
    for (const s of ['typed', 'pasted', 'generated', 'copied']) expect(await ok({ source: s }), s).toBe('no error');
    expect(await ok({ source: 'other' })).toMatch(/^23514/);
    // A cards value that is not an array.
    expect(await failure(d.as(A, `insert into ${S}.decks (title, cards, source) values ('T', '{"t":"x"}', 'typed')`))).toMatch(/^(P0001 bad_deck \| Cards|23514)/);
  });

  it("moves updated_at on an owner's edit only, and the trigger runs as authenticated in both success cases", async () => {
    const shared = await sharedDeck();
    const id = shared.id;
    // The owner's insert above and this edit ran as `authenticated` (test/db.ts `as`): a helper call would have failed.
    const t0 = (await deckRow(id)).updated_at as Date;
    await d.su(`update ${S}.decks set updated_at = updated_at - interval '1 hour' where id = $1`, [id]);
    const t1 = (await deckRow(id)).updated_at as Date;
    expect(t1.getTime()).toBeLessThan(t0.getTime());
    const runs = async (who: string | null, fn: string, args: unknown[]) => {
      await d.rpc(who, fn, args);
      expect(((await deckRow(id)).updated_at as Date).getTime(), fn).toBe(t1.getTime());
    };
    await runs(null, 'count_play', [shared.code]);
    const admin = uid(0xad1);
    await d.makeAdmin(admin);
    await runs(admin, 'admin_hide_deck', [id]);
    await runs(admin, 'admin_restore_deck', [id]);
    await runs(shared.owner, 'unshare_deck', [id]);
    await runs(shared.owner, 'share_deck', [id]);
    // R1.1-5: an owner's edit of the source alone moves it.
    const src = await d.insertDeck(shared.owner, { source: 'typed' });
    await d.su(`update ${S}.decks set updated_at = updated_at - interval '1 hour' where id = $1`, [src]);
    const s0 = ((await deckRow(src)).updated_at as Date).getTime();
    await d.as(shared.owner, `update ${S}.decks set source = 'pasted' where id = $1`, [src]);
    expect(((await deckRow(src)).updated_at as Date).getTime()).toBeGreaterThan(s0);
    // An update that changes nothing the owner may change keeps it too.
    await d.as(shared.owner, `update ${S}.decks set title = title where id = $1`, [id]);
    expect(((await deckRow(id)).updated_at as Date).getTime()).toBe(t1.getTime());
    const roles = await d.as<{ r: string }>(shared.owner, `update ${S}.decks set title = 'Edited' where id = $1 returning current_user as r`, [id]);
    expect(roles).toEqual([{ r: 'authenticated' }]);
    expect(((await deckRow(id)).updated_at as Date).getTime()).toBeGreaterThan(t1.getTime());
  });

  it('checks an edit of a shared deck: good text passes, a blocked word fails with the fields in the detail (S3-2)', async () => {
    const s = await sharedDeck();
    expect(await failure(d.as(s.owner, `update ${S}.decks set title = 'Farm animals' where id = $1`, [s.id]))).toBe('no error');
    const bad = await failure(d.as(s.owner, `update ${S}.decks set title = 'Holy shit', cards = jsonb_set(cards, '{6}', '{"t":"Fine","h":"5h1t"}') where id = $1`, [s.id]));
    expect(bad).toBe('P0001 not_kid_safe | [{"field": "Title", "category": "profanity"}, {"field": "Card 7\'s clue", "category": "profanity"}]');
    expect(await failure(d.as(s.owner, `update ${S}.decks set topic = 'see www.example.com' where id = $1`, [s.id]))).toBe(
      'P0001 bad_card | [{"field": "Topic note", "category": "link"}]',
    );
    // An unshared deck takes any text: the check runs at sharing.
    const A = await person();
    const id = await d.insertDeck(A);
    expect(await failure(d.as(A, `update ${S}.decks set title = 'Holy shit' where id = $1`, [id]))).toBe('no error');
  });
});

describe('AC-12 confirm_adult, share_deck and unshare_deck', () => {
  it('refuses with each code', async () => {
    const A = await person();
    const id = await d.insertDeck(A);
    expect(await d.rpc(uid(0xfff0), 'share_deck', [id])).toEqual({ ok: false, code: 'no_such_deck' });
    const B = await person();
    expect(await d.rpc(B, 'share_deck', [id])).toEqual({ ok: false, code: 'no_such_deck' });
    // not_signed_in: authenticated without a subject (as a function called by the owner role with no claims).
    expect(await d.su(`select ${S}.share_deck($1) as r`, [id])).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
    // adult_not_confirmed: a person with no people row, and one with a row but no confirmation (decks put in by the owner role).
    for (const touch of [false, true]) {
      const C = await person(false);
      if (touch) await d.rpc(C, 'touch_person');
      const [{ id: cid }] = await d.su<{ id: string }>(`insert into ${S}.decks (user_id, title, cards, source) values ($1, 'T', $2, 'typed') returning id`, [C, JSON.stringify(cards(6))]);
      expect(await d.rpc(C, 'share_deck', [cid])).toEqual({ ok: false, code: 'adult_not_confirmed' });
    }
    const admin = uid(0xad2);
    await d.makeAdmin(admin);
    const blocked = await person();
    const bid = await d.insertDeck(blocked);
    await d.rpc(admin, 'admin_block_sharing', [blocked]);
    expect(await d.rpc(blocked, 'share_deck', [bid])).toEqual({ ok: false, code: 'sharing_blocked' });
    const hid = await d.insertDeck(A);
    await d.rpc(admin, 'admin_hide_deck', [hid]);
    expect(await d.rpc(A, 'share_deck', [hid])).toEqual({ ok: false, code: 'deck_hidden' });
    const few = await d.insertDeck(A, { cards: cards(LIMITS.minCardsToPlay - 1) });
    expect(await d.rpc(A, 'share_deck', [few])).toEqual({ ok: false, code: 'too_few_cards' });
    const five = await d.insertDeck(A, { cards: cards(LIMITS.minCardsToPlay) });
    expect((await d.rpc<Answer>(A, 'share_deck', [five])).ok).toBe(true);
  });

  it('names every failing field: a slur or a link in the title, the topic note, a card and a clue', async () => {
    const A = await person();
    const c7 = (t: string, h?: string) => [...cards(6), h === undefined ? { t } : { t, h }];
    const cases: [Parameters<Db['insertDeck']>[1], string][] = [
      [{ title: 'Faggot deck' }, 'Title'],
      [{ topic: 'for the f@g kids' }, 'Topic note'],
      [{ cards: c7('Wetback') }, 'Card 7'],
      [{ cards: c7('Fine', 'k1ke') }, "Card 7's clue"],
    ];
    for (const [deck, field] of cases) {
      const id = await d.insertDeck(A, deck);
      expect(await d.rpc(A, 'share_deck', [id]), field).toEqual({ ok: false, code: 'not_kid_safe', fields: [{ field, category: 'hate' }] });
    }
    const links: [Parameters<Db['insertDeck']>[1], string][] = [
      [{ title: 'Go to http://x.test' }, 'Title'],
      [{ topic: 'www.example.org' }, 'Topic note'],
      [{ cards: c7('me@example.com') }, 'Card 7'],
      [{ cards: c7('Fine', 'mail a@b.co') }, "Card 7's clue"],
    ];
    for (const [deck, field] of links) {
      const id = await d.insertDeck(A, deck);
      expect(await d.rpc(A, 'share_deck', [id]), field).toEqual({ ok: false, code: 'bad_card', fields: [{ field, category: 'link' }] });
    }
    // Both at once: not_kid_safe, listing the link too.
    const both = await d.insertDeck(A, { title: 'shit', topic: 'www.x.org' });
    expect(await d.rpc(A, 'share_deck', [both])).toEqual({
      ok: false,
      code: 'not_kid_safe',
      fields: [
        { field: 'Title', category: 'profanity' },
        { field: 'Topic note', category: 'link' },
      ],
    });
  });

  it('makes a 12-letter code from the 31-letter alphabet, the same on a second call, a new one after unshare', async () => {
    const A = await person();
    const id = await d.insertDeck(A);
    const first = await d.rpc<Answer>(A, 'share_deck', [id]);
    expect(first.share_code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{12}$/);
    expect((await deckRow(id)).shared_at).not.toBeNull();
    expect((await d.rpc<Answer>(A, 'share_deck', [id])).share_code).toBe(first.share_code);
    expect(await d.rpc(A, 'unshare_deck', [id])).toEqual({ ok: true });
    const row = await deckRow(id);
    expect([row.share_code, row.shared_at]).toEqual([null, null]);
    expect(await d.rpc(null, 'shared_deck', [first.share_code])).toEqual({ status: 'not_found' });
    const again = await d.rpc<Answer>(A, 'share_deck', [id]);
    expect(again.share_code).not.toBe(first.share_code);
    expect(await d.rpc(uid(0xfff1), 'unshare_deck', [id])).toEqual({ ok: false, code: 'no_such_deck' });
    expect(await d.su(`select ${S}.unshare_deck($1) as r`, [id])).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
  });

  it('draws again on a collision', async () => {
    const A = await person();
    const taken = await d.insertDeck(A);
    const fresh = await d.insertDeck(A);
    // Replace the byte source for this test: two draws that make the same code, then another.
    await d.su(`create table ${S}.test_draws (n serial primary key, b bytea)`);
    const bytes = (v: number) => `'\\x${v.toString(16).padStart(2, '0').repeat(14)}'::bytea`;
    await d.su(`insert into ${S}.test_draws (b) values (${bytes(0)}), (${bytes(0)}), (${bytes(1)})`);
    await d.su(`create or replace function ${S}.code_bytes() returns bytea language sql volatile security definer set search_path = '' as $$
      delete from ${S}.test_draws where n = (select min(n) from ${S}.test_draws) returning b $$`);
    try {
      expect((await d.rpc<Answer>(A, 'share_deck', [taken])).share_code).toBe('222222222222');
      expect((await d.rpc<Answer>(A, 'share_deck', [fresh])).share_code).toBe('333333333333');
    } finally {
      await d.db.exec(MIGRATION);
      await d.su(`drop table ${S}.test_draws`);
    }
    // Bytes of 248 and above are skipped so that each letter is equally likely.
    expect(await d.su(`select ${S}.code_bytes() is not null as r`)).toEqual([{ r: true }]);
  });

  it('confirm_adult keeps the first time', async () => {
    const A = await person(false);
    const first = await d.rpc<Answer>(A, 'confirm_adult');
    await d.su(`update ${S}.people set adult_confirmed_at = adult_confirmed_at - interval '1 day' where user_id = $1`, [A]);
    const kept = (await d.su<{ t: Date }>(`select adult_confirmed_at as t from ${S}.people where user_id = $1`, [A]))[0].t;
    const second = await d.rpc<Answer>(A, 'confirm_adult');
    expect(first.ok).toBe(true);
    expect(new Date(second.adult_confirmed_at as string).getTime()).toBe(kept.getTime());
    expect(await d.su(`select ${S}.confirm_adult() as r`)).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
  });
});

describe('AC-13 shared_deck, report_deck and count_play for anon', () => {
  it('shared_deck answers ok with the deck and nothing of its owner; hidden; not_found the same way for three cases', async () => {
    const s = await sharedDeck(undefined, { title: 'Pets', topic: 'Class 3', cards: [...cards(5), { t: 'Cat', h: 'Meows' }] });
    expect(await d.rpc(null, 'shared_deck', [s.code])).toEqual({
      status: 'ok',
      title: 'Pets',
      topic: 'Class 3',
      cards: [...cards(5), { t: 'Cat', h: 'Meows' }],
      plays: 0,
    });
    const admin = uid(0xad3);
    await d.makeAdmin(admin);
    await d.rpc(admin, 'admin_hide_deck', [s.id]);
    expect(await d.rpc(null, 'shared_deck', [s.code])).toEqual({ status: 'hidden' });
    const gone = await sharedDeck();
    const unshared = await sharedDeck();
    await d.as(gone.owner, `delete from ${S}.decks where id = $1`, [gone.id]);
    await d.rpc(unshared.owner, 'unshare_deck', [unshared.id]);
    for (const code of ['zzzzzzzzzzzz', gone.code, unshared.code, '!!', '', null]) {
      expect(await d.rpc(null, 'shared_deck', [code]), String(code)).toEqual({ status: 'not_found' });
    }
  });

  it('report_deck checks its input, stores only the hash and answers each case', async () => {
    const s = await sharedDeck();
    const r = reporterId(1);
    const bad: unknown[][] = [
      [s.code, 'abc', 'spam', null],
      [s.code, 'g'.repeat(16), 'spam', null],
      [s.code, 'a'.repeat(65), 'spam', null],
      [s.code, 'a'.repeat(15), 'spam', null],
      [s.code, r, 'rude', null],
      [s.code, r, 'spam', 'x'.repeat(LIMITS.reportNote + 1)],
      [s.code, null, 'spam', null],
    ];
    for (const args of bad) expect(await d.rpc(null, 'report_deck', args), JSON.stringify(args)).toEqual({ ok: false, code: 'bad_request' });
    expect(await d.rpc(null, 'report_deck', [s.code, 'A'.repeat(16), 'other', null])).toEqual({ ok: true });
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(0x51), 'unsafe', null])).toEqual({ ok: true });
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(0x52), 'personal_info', null])).toEqual({ ok: true });
    expect(await d.rpc(null, 'report_deck', [s.code, r, 'spam', 'n'.repeat(LIMITS.reportNote)])).toEqual({ ok: false, code: 'under_review' });
    const t = await sharedDeck();
    expect(await d.rpc(null, 'report_deck', [t.code, r, 'personal_info', 'n'.repeat(LIMITS.reportNote)])).toEqual({ ok: true });
    expect(await d.rpc(null, 'report_deck', [t.code, r, 'spam', null])).toEqual({ ok: false, code: 'already_reported' });
    const stored = await d.su<{ reporter: string }>(`select reporter from ${S}.reports where deck_id = $1`, [t.id]);
    const { createHash } = await import('node:crypto');
    expect(stored).toEqual([{ reporter: createHash('sha256').update(r + t.id).digest('hex') }]);
    // The same device on another deck gets another hash: the two cannot be linked.
    const u = await sharedDeck();
    await d.rpc(null, 'report_deck', [u.code, r, 'spam', null]);
    const other = await d.su<{ reporter: string }>(`select reporter from ${S}.reports where deck_id = $1`, [u.id]);
    expect(other[0].reporter).not.toBe(stored[0].reporter);
    for (const code of ['zzzzzzzzzzzz', 'bad', null]) expect(await d.rpc(null, 'report_deck', [code, r, 'spam', null])).toEqual({ ok: false, code: 'not_found' });
    const unshared = await sharedDeck();
    await d.rpc(unshared.owner, 'unshare_deck', [unshared.id]);
    expect(await d.rpc(null, 'report_deck', [unshared.code, r, 'spam', null])).toEqual({ ok: false, code: 'not_found' });
  });

  it('a report on a hidden deck adds no row', async () => {
    const s = await sharedDeck();
    const admin = uid(0xad4);
    await d.makeAdmin(admin);
    await d.rpc(admin, 'admin_hide_deck', [s.id]);
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(9), 'spam', 'x'])).toEqual({ ok: false, code: 'under_review' });
    expect(await d.su(`select * from ${S}.reports where deck_id = $1`, [s.id])).toEqual([]);
  });

  it('count_play adds one, sets last_played_at, ignores a call within a second and changes nothing else', async () => {
    const s = await sharedDeck();
    const before = await deckRow(s.id);
    expect(await d.rpc(null, 'count_play', [s.code])).toEqual({ ok: true, counted: true });
    const after = await deckRow(s.id);
    expect(after.plays).toBe(1);
    expect(after.last_played_at).not.toBeNull();
    expect({ ...after, plays: before.plays, last_played_at: null }).toEqual(before);
    expect(await d.rpc(null, 'count_play', [s.code])).toEqual({ ok: true, counted: false });
    expect((await deckRow(s.id)).plays).toBe(1);
    await d.su(`update ${S}.decks set last_played_at = now() - interval '1001 milliseconds' where id = $1`, [s.id]);
    expect(await d.rpc(null, 'count_play', [s.code])).toEqual({ ok: true, counted: true });
    expect((await deckRow(s.id)).plays).toBe(2);
    expect(await d.rpc(null, 'shared_deck', [s.code])).toMatchObject({ plays: 2 });
    const other = await sharedDeck();
    await d.rpc(other.owner, 'unshare_deck', [other.id]);
    for (const code of [other.code, 'zzzzzzzzzzzz', 'x', null]) expect(await d.rpc(null, 'count_play', [code])).toEqual({ ok: false });
    const admin = uid(0xad5);
    await d.makeAdmin(admin);
    await d.rpc(admin, 'admin_hide_deck', [s.id]);
    expect(await d.rpc(null, 'count_play', [s.code])).toEqual({ ok: false });
  });
});

describe('AC-14 reports hide a deck after three distinct reporters (one connection; the race is in schema-race.test.ts)', () => {
  it('hides after the third, counts a repeated reporter once, and the owner cannot undo it', async () => {
    const s = await sharedDeck();
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', 'one']);
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', 'again'])).toEqual({ ok: false, code: 'already_reported' });
    await d.rpc(null, 'report_deck', [s.code, reporterId(2), 'unsafe', null]);
    expect((await deckRow(s.id)).status).toBe('ok');
    await d.rpc(null, 'report_deck', [s.code, reporterId(3), 'other', 'three']);
    const row = await deckRow(s.id);
    expect([row.status, row.hidden_reason]).toEqual(['hidden', 'reports']);
    expect(await d.rpc(null, 'shared_deck', [s.code])).toEqual({ status: 'hidden' });
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(4), 'spam', null])).toEqual({ ok: false, code: 'under_review' });
    const open = await d.su<{ n: number }>(`select count(*)::int as n from ${S}.reports where deck_id = $1 and dismissed_at is null`, [s.id]);
    expect(open[0].n).toBe(LIMITS.hideAfterReporters);
    expect(await d.rpc(s.owner, 'share_deck', [s.id])).toEqual({ ok: false, code: 'deck_hidden' });
    expect(await failure(d.as(s.owner, `update ${S}.decks set status = 'ok' where id = $1`, [s.id]))).toBe('P0001 read_only_column | status');
    expect(await failure(d.as(s.owner, `update ${S}.decks set hidden_reason = null where id = $1`, [s.id]))).toBe('P0001 read_only_column | hidden_reason');
  });

  it('dismiss clears the notes and keeps the status; restore makes it ok, dismisses and needs three new reporters', async () => {
    const admin = uid(0xad6);
    await d.makeAdmin(admin);
    const s = await sharedDeck();
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', 'note one']);
    await d.rpc(null, 'report_deck', [s.code, reporterId(2), 'spam', 'note two']);
    expect(await d.rpc(admin, 'admin_dismiss_reports', [s.id])).toEqual({ ok: true, dismissed: 2 });
    const notes = await d.su<{ note: string | null; dismissed: boolean }>(`select note, dismissed_at is not null as dismissed from ${S}.reports where deck_id = $1`, [s.id]);
    expect(notes).toEqual([
      { note: null, dismissed: true },
      { note: null, dismissed: true },
    ]);
    expect((await deckRow(s.id)).status).toBe('ok');
    // A dismissed reporter cannot report again; three new ones hide it.
    expect(await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', null])).toEqual({ ok: false, code: 'already_reported' });
    for (const n of [3, 4]) await d.rpc(null, 'report_deck', [s.code, reporterId(n), 'spam', 'x']);
    expect((await deckRow(s.id)).status).toBe('ok');
    await d.rpc(null, 'report_deck', [s.code, reporterId(5), 'spam', 'x']);
    expect((await deckRow(s.id)).status).toBe('hidden');
    expect(await d.rpc(admin, 'admin_restore_deck', [s.id])).toEqual({ ok: true });
    const row = await deckRow(s.id);
    expect([row.status, row.hidden_reason, row.share_code]).toEqual(['ok', null, s.code]);
    const open = await d.su(`select * from ${S}.reports where deck_id = $1 and (dismissed_at is null or note is not null)`, [s.id]);
    expect(open).toEqual([]);
    expect(await d.rpc(null, 'shared_deck', [s.code])).toMatchObject({ status: 'ok' });
    for (const n of [6, 7]) await d.rpc(null, 'report_deck', [s.code, reporterId(n), 'spam', null]);
    expect((await deckRow(s.id)).status).toBe('ok');
    await d.rpc(null, 'report_deck', [s.code, reporterId(8), 'spam', null]);
    expect((await deckRow(s.id)).status).toBe('hidden');
  });
});

describe('AC-16 touch_person, confirm_adult, copy_shared_deck, export_my_data and delete_my_data', () => {
  it('touch_person: a row with equal times, nothing within the hour, last_seen only after it', async () => {
    const A = await person(false);
    expect(await d.rpc(A, 'touch_person')).toEqual({ ok: true });
    const row = async () => (await d.su<{ first_seen: Date; last_seen: Date; adult_confirmed_at: Date | null }>(`select first_seen, last_seen, adult_confirmed_at from ${S}.people where user_id = $1`, [A]))[0];
    const r1 = await row();
    expect(r1.first_seen.getTime()).toBe(r1.last_seen.getTime());
    await d.su(`update ${S}.people set first_seen = first_seen - interval '59 minutes', last_seen = last_seen - interval '59 minutes' where user_id = $1`, [A]);
    const r2 = await row();
    await d.rpc(A, 'touch_person');
    expect(await row()).toEqual(r2);
    await d.su(`update ${S}.people set first_seen = first_seen - interval '2 minutes', last_seen = last_seen - interval '2 minutes' where user_id = $1`, [A]);
    const r3 = await row();
    await d.rpc(A, 'touch_person');
    const r4 = await row();
    expect(r4.first_seen).toEqual(r3.first_seen);
    expect(r4.last_seen.getTime()).toBeGreaterThan(r3.last_seen.getTime());
    expect(r4.adult_confirmed_at).toBeNull();
    expect(await d.su(`select ${S}.touch_person() as r`)).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
  });

  it('confirm_adult makes the people row when there is none', async () => {
    const A = await person(false);
    expect(await d.su(`select * from ${S}.people where user_id = $1`, [A])).toEqual([]);
    await d.rpc(A, 'confirm_adult');
    const rows = await d.su<{ ok: boolean }>(`select adult_confirmed_at is not null and first_seen = last_seen as ok from ${S}.people where user_id = $1`, [A]);
    expect(rows).toEqual([{ ok: true }]);
  });

  it('copy_shared_deck refuses each case and otherwise makes a private copy with nothing of the first owner', async () => {
    const longTitle = 'L'.repeat(LIMITS.deckTitle);
    const s = await sharedDeck(undefined, { title: longTitle, topic: 'Topic', cards: [...cards(5), { t: 'Six', h: 'Clue' }], source: 'generated' });
    await d.rpc(null, 'count_play', [s.code]);
    expect(await d.su(`select ${S}.copy_shared_deck($1) as r`, [s.code])).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
    const B = await person();
    for (const code of ['zzzzzzzzzzzz', 'x', null]) expect(await d.rpc(B, 'copy_shared_deck', [code])).toEqual({ ok: false, code: 'not_found' });
    const gone = await sharedDeck();
    await d.as(gone.owner, `delete from ${S}.decks where id = $1`, [gone.id]);
    expect(await d.rpc(B, 'copy_shared_deck', [gone.code])).toEqual({ ok: false, code: 'not_found' });
    const unshared = await sharedDeck();
    await d.rpc(unshared.owner, 'unshare_deck', [unshared.id]);
    expect(await d.rpc(B, 'copy_shared_deck', [unshared.code])).toEqual({ ok: false, code: 'not_found' });
    const hidden = await sharedDeck();
    const admin = uid(0xad7);
    await d.makeAdmin(admin);
    await d.rpc(admin, 'admin_hide_deck', [hidden.id]);
    expect(await d.rpc(B, 'copy_shared_deck', [hidden.code])).toEqual({ ok: false, code: 'deck_hidden' });
    const child = await person(false);
    expect(await d.rpc(child, 'copy_shared_deck', [s.code])).toEqual({ ok: false, code: 'adult_not_confirmed' });
    const full = await person();
    for (let i = 0; i < LIMITS.decksPerPerson; i++) await d.insertDeck(full);
    expect(await d.rpc(full, 'copy_shared_deck', [s.code])).toEqual({ ok: false, code: 'deck_limit', message: DECK_LIMIT_SENTENCE });
    const r = await d.rpc<Answer>(B, 'copy_shared_deck', [s.code]);
    expect(r.ok).toBe(true);
    const copy = await deckRow(r.deck_id as string);
    expect(copy).toMatchObject({
      user_id: B,
      title: `Copy of ${longTitle}`.slice(0, LIMITS.deckTitle),
      topic: 'Topic',
      cards: [...cards(5), { t: 'Six', h: 'Clue' }],
      source: 'copied',
      status: 'ok',
      hidden_reason: null,
      share_code: null,
      shared_at: null,
      plays: 0,
      last_played_at: null,
    });
    expect((copy.title as string).length).toBe(LIMITS.deckTitle);
    expect(await d.as(B, `select id from ${S}.decks`)).toEqual([{ id: r.deck_id }]);
  });

  it("export_my_data returns the caller's row and decks and nothing of anyone else's", async () => {
    const A = await person();
    const B = await person();
    const a1 = await d.insertDeck(A, { title: 'A one', topic: 'T', cards: cards(5) });
    await d.rpc(A, 'share_deck', [a1]);
    await d.insertDeck(A, { title: 'A two' });
    await d.insertDeck(B, { title: 'B secret' });
    const e = await d.rpc<Record<string, unknown>>(A, 'export_my_data');
    expect(e.format).toBe('share-a-deck-export-1');
    expect(e.person).toMatchObject({ first_seen: expect.any(String), adult_confirmed_at: expect.any(String), share_blocked_at: null });
    const decks = e.decks as Record<string, unknown>[];
    expect(decks.map((x) => x.title)).toEqual(['A one', 'A two']);
    expect(decks[0]).toMatchObject({ topic: 'T', cards: cards(5), source: 'typed', shared: true, plays: 0, share_code: expect.any(String) });
    expect(Object.keys(decks[0]).sort()).toEqual(['cards', 'created_at', 'hidden_reason', 'id', 'last_played_at', 'plays', 'share_code', 'shared', 'shared_at', 'source', 'status', 'title', 'topic', 'updated_at']);
    expect(JSON.stringify(e)).not.toContain('B secret');
    expect(JSON.stringify(e)).not.toContain(B);
    expect(await d.su(`select ${S}.export_my_data() as r`)).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
  });

  it("delete_my_data deletes the caller's decks and their reports, keeps the people row and nobody else's data", async () => {
    const A = await person();
    const B = await person();
    const s = await sharedDeck(A);
    await d.insertDeck(A);
    const b = await sharedDeck(B);
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', null]);
    await d.rpc(null, 'report_deck', [b.code, reporterId(1), 'spam', null]);
    expect(await d.rpc(A, 'delete_my_data')).toEqual({ ok: true, deleted: 2 });
    expect(await d.as(A, `select id from ${S}.decks`)).toEqual([]);
    expect(await d.su(`select user_id from ${S}.people where user_id = $1`, [A])).toEqual([{ user_id: A }]);
    expect(await d.su(`select id from ${S}.reports where deck_id = $1`, [s.id])).toEqual([]);
    expect(await d.rpc(null, 'shared_deck', [s.code])).toEqual({ status: 'not_found' });
    expect(await d.rpc(null, 'shared_deck', [b.code])).toMatchObject({ status: 'ok' });
    expect(await d.su(`select count(*)::int as n from ${S}.reports where deck_id = $1`, [b.id])).toEqual([{ n: 1 }]);
    expect(await d.su(`select ${S}.delete_my_data() as r`)).toEqual([{ r: { ok: false, code: 'not_signed_in' } }]);
  });
});

describe('AC-17 the admin functions', () => {
  const ADMIN = uid(0xadad);
  beforeAll(async () => {
    await d.makeAdmin(ADMIN);
    await d.rpc(ADMIN, 'touch_person');
  });

  it('refuses a signed-in non-admin with not_admin and changes nothing; anon gets a permission error', async () => {
    const A = await person();
    const s = await sharedDeck(A);
    const before = await deckRow(s.id);
    const calls: [string, unknown[]][] = [
      ['admin_users', []],
      ['admin_stats', []],
      ['admin_reports', []],
      ['admin_deck', [s.id]],
      ['admin_hide_deck', [s.id]],
      ['admin_restore_deck', [s.id]],
      ['admin_delete_deck', [s.id]],
      ['admin_dismiss_reports', [s.id]],
      ['admin_block_sharing', [A]],
      ['admin_unblock_sharing', [A]],
      ['admin_add_blocked_term', ['zebra', 'profanity']],
      ['admin_remove_blocked_term', ['shit']],
    ];
    for (const [fn, args] of calls) {
      expect(await d.rpc(A, fn, args), fn).toEqual({ ok: false, code: 'not_admin' });
      expect(await failure(d.rpc(null, fn, args)), fn).toMatch(new RegExp(`^42501 permission denied for function ${fn}`));
    }
    expect(await deckRow(s.id)).toEqual(before);
    expect(await d.su(`select term from ${S}.blocked_terms where term in ('zebra', 'shit')`)).toEqual([{ term: 'shit' }]);
    expect(await d.su(`select share_blocked_at from ${S}.people where user_id = $1`, [A])).toEqual([{ share_blocked_at: null }]);
  });

  it('admin_users lists the people, newest first, with their counts', async () => {
    const A = uid(next++);
    await d.addUser(A, 'ann@example.com', 'Ann Teacher');
    await d.rpc(A, 'confirm_adult');
    await sharedDeck(A);
    await d.insertDeck(A);
    await d.su(`update ${S}.people set first_seen = now() + interval '1 day' where user_id = $1`, [A]);
    const r = await d.rpc<{ ok: boolean; users: Record<string, unknown>[] }>(ADMIN, 'admin_users');
    expect(r.ok).toBe(true);
    expect(r.users[0]).toMatchObject({ user_id: A, email: 'ann@example.com', display_name: 'Ann Teacher', decks: 2, shared: 1, share_blocked_at: null });
    expect(Object.keys(r.users[0]).sort()).toEqual(['decks', 'display_name', 'email', 'first_seen', 'last_seen', 'share_blocked_at', 'shared', 'user_id']);
    const times = r.users.map((u) => new Date(u.first_seen as string).getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
    expect(r.users.length).toBeLessThanOrEqual(LIMITS.adminUsers);
    await d.su(`update ${S}.people set first_seen = now() where user_id = $1`, [A]);
  });

  it('admin_users stops at 2,000 people', async () => {
    const fresh = await startDb();
    const admin = uid(1);
    await fresh.makeAdmin(admin);
    await fresh.su(`insert into auth.users (id, email) select ('00000000-0000-4000-9000-' || lpad(to_hex(g), 12, '0'))::uuid, 'p' || g || '@x.test' from generate_series(1, 2001) g`);
    await fresh.su(`insert into ${S}.people (user_id) select id from auth.users where email like 'p%@x.test'`);
    const r = await fresh.rpc<{ users: unknown[] }>(admin, 'admin_users');
    expect(r.users.length).toBe(LIMITS.adminUsers);
  }, 60_000);

  it('admin_stats counts people, new people, decks, shared decks, plays and open reports', async () => {
    const r = await d.rpc<Record<string, number>>(ADMIN, 'admin_stats');
    const [c] = await d.su<Record<string, number>>(
      `select (select count(*)::int from ${S}.people) as people, (select count(*)::int from ${S}.decks) as decks,
              (select count(*)::int from ${S}.decks where share_code is not null) as shared, (select coalesce(sum(plays), 0)::int from ${S}.decks) as plays,
              (select count(*)::int from ${S}.reports where dismissed_at is null) as open_reports`,
    );
    expect(r).toMatchObject({ ok: true, ...c });
    expect(r.new_7d).toBeLessThanOrEqual(r.people);
    expect(r.new_7d).toBeGreaterThan(0);
  });

  it('admin_reports holds what the admin needs to act: reported decks, hidden decks, the owner (S3-1 (a))', async () => {
    const owner = uid(next++);
    await d.addUser(owner, 'owner@example.com');
    await d.rpc(owner, 'confirm_adult');
    const reported = await sharedDeck(owner, { title: 'Reported', cards: cards(7) });
    await d.rpc(null, 'report_deck', [reported.code, reporterId(1), 'spam', 'n1']);
    await d.rpc(null, 'report_deck', [reported.code, reporterId(2), 'unsafe', null]);
    const byTerm = await sharedDeck(owner, { title: 'Garden', cards: [...cards(5), { t: 'Pull weeds' }] });
    expect(await d.rpc(ADMIN, 'admin_add_blocked_term', ['Pull Weeds', 'drugs'])).toEqual({ ok: true, term: 'pull weeds', hidden: 1 });
    const dismissed = await sharedDeck(owner, { title: 'Dismissed' });
    for (const n of [1, 2, 3]) await d.rpc(null, 'report_deck', [dismissed.code, reporterId(n), 'spam', null]);
    await d.rpc(ADMIN, 'admin_dismiss_reports', [dismissed.id]);
    const restored = await sharedDeck(owner, { title: 'Restored' });
    await d.rpc(ADMIN, 'admin_hide_deck', [restored.id]);
    await d.rpc(ADMIN, 'admin_restore_deck', [restored.id]);
    await d.rpc(ADMIN, 'admin_block_sharing', [owner]);
    const r = await d.rpc<{ ok: boolean; decks: Record<string, unknown>[] }>(ADMIN, 'admin_reports');
    const by = (id: string) => r.decks.find((x) => x.deck_id === id);
    expect(by(reported.id)).toMatchObject({
      title: 'Reported',
      cards: 7,
      status: 'ok',
      hidden_reason: null,
      open_reports: 2,
      reasons: ['spam', 'unsafe'],
      owner_id: owner,
      owner_email: 'owner@example.com',
      owner_sharing_blocked: true,
    });
    expect(by(byTerm.id)).toMatchObject({ status: 'hidden', hidden_reason: 'term', open_reports: 0, reasons: [] });
    expect(by(dismissed.id)).toMatchObject({ status: 'hidden', hidden_reason: 'reports', open_reports: 0 });
    expect(by(restored.id)).toBeUndefined();
    await d.rpc(ADMIN, 'admin_remove_blocked_term', ['pull weeds']);
  });

  it("admin_deck returns the deck's cards, hidden or not, and each open report's reason, note and time", async () => {
    const s = await sharedDeck(undefined, { title: 'Look', cards: cards(5) });
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'personal_info', 'has a name']);
    await d.rpc(null, 'report_deck', [s.code, reporterId(2), 'other', null]);
    await d.rpc(ADMIN, 'admin_hide_deck', [s.id]);
    const r = await d.rpc<{ ok: boolean; deck: Record<string, unknown>; reports: Record<string, unknown>[] }>(ADMIN, 'admin_deck', [s.id]);
    expect(r.deck).toMatchObject({ id: s.id, title: 'Look', cards: cards(5), status: 'hidden', hidden_reason: 'admin', shared: true });
    // Ordered by time, then by the random id: two reports in the same millisecond may come either way (a flake seen
    // once on day 2, D-37), so the pair is compared without its order.
    expect(r.reports.map((x) => [x.reason, x.note]).sort()).toEqual([
      ['other', null],
      ['personal_info', 'has a name'],
    ]);
    expect(r.reports[0].created_at).toEqual(expect.any(String));
    expect(await d.rpc(ADMIN, 'admin_deck', [uid(0xdead)])).toEqual({ ok: false, code: 'not_found' });
  });

  it('hide, restore, delete and dismiss do what their names say', async () => {
    const s = await sharedDeck();
    expect(await d.rpc(ADMIN, 'admin_hide_deck', [s.id])).toEqual({ ok: true });
    expect(await deckRow(s.id)).toMatchObject({ status: 'hidden', hidden_reason: 'admin' });
    expect(await d.rpc(ADMIN, 'admin_restore_deck', [s.id])).toEqual({ ok: true });
    expect(await deckRow(s.id)).toMatchObject({ status: 'ok', hidden_reason: null });
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', 'n']);
    expect(await d.rpc(ADMIN, 'admin_dismiss_reports', [s.id])).toEqual({ ok: true, dismissed: 1 });
    expect(await d.rpc(ADMIN, 'admin_delete_deck', [s.id])).toEqual({ ok: true });
    expect(await d.su(`select id from ${S}.decks where id = $1`, [s.id])).toEqual([]);
    expect(await d.su(`select id from ${S}.reports where deck_id = $1`, [s.id])).toEqual([]);
    for (const fn of ['admin_hide_deck', 'admin_restore_deck', 'admin_delete_deck']) expect(await d.rpc(ADMIN, fn, [s.id]), fn).toEqual({ ok: false, code: 'not_found' });
    expect(await d.rpc(ADMIN, 'admin_dismiss_reports', [s.id])).toEqual({ ok: true, dismissed: 0 });
  });

  it('block_sharing marks the person and unshares their decks; unblock clears the mark and shares nothing again', async () => {
    const A = await person();
    const one = await sharedDeck(A);
    const two = await sharedDeck(A);
    const B = await person();
    const theirs = await sharedDeck(B);
    expect(await d.rpc(ADMIN, 'admin_block_sharing', [A])).toEqual({ ok: true, unshared: 2 });
    expect(await d.rpc(null, 'shared_deck', [one.code])).toEqual({ status: 'not_found' });
    expect(await d.rpc(null, 'shared_deck', [two.code])).toEqual({ status: 'not_found' });
    expect(await d.rpc(null, 'shared_deck', [theirs.code])).toMatchObject({ status: 'ok' });
    const users = await d.rpc<{ users: Record<string, unknown>[] }>(ADMIN, 'admin_users');
    expect(users.users.find((u) => u.user_id === A)?.share_blocked_at).toEqual(expect.any(String));
    expect(await d.rpc(ADMIN, 'admin_unblock_sharing', [A])).toEqual({ ok: true });
    expect(await d.su(`select share_blocked_at from ${S}.people where user_id = $1`, [A])).toEqual([{ share_blocked_at: null }]);
    expect(await d.as(A, `select id from ${S}.decks where share_code is not null`)).toEqual([]);
    expect((await d.rpc<Answer>(A, 'share_deck', [one.id])).ok).toBe(true);
    const nobody = uid(0xbeef);
    expect(await d.rpc(ADMIN, 'admin_block_sharing', [nobody])).toEqual({ ok: false, code: 'not_found' });
    expect(await d.rpc(ADMIN, 'admin_unblock_sharing', [nobody])).toEqual({ ok: false, code: 'not_found' });
  });

  it('add_blocked_term normalises, refuses it from then on, hides every shared deck that now fails in any field, and answers how many', async () => {
    const term = 'Grumbleweed';
    const inTitle = await sharedDeck(undefined, { title: 'GRUMBLEWÉED club' });
    const inTopic = await sharedDeck(undefined, { topic: 'all about grumbleweed' });
    const inCard = await sharedDeck(undefined, { cards: [...cards(5), { t: 'Grumbleweed' }] });
    const inClue = await sharedDeck(undefined, { cards: [...cards(5), { t: 'Plant', h: 'a grumble weed? no, grumbleweed' }] });
    const clean = await sharedDeck(undefined, { title: 'Grumbleweeds are plural' });
    const unsharedOwner = await person();
    const unshared = await d.insertDeck(unsharedOwner, { title: 'grumbleweed' });
    expect(await d.rpc(ADMIN, 'admin_add_blocked_term', [term, 'drugs'])).toEqual({ ok: true, term: 'grumbleweed', hidden: 4 });
    for (const s of [inTitle, inTopic, inCard, inClue]) expect(await deckRow(s.id)).toMatchObject({ status: 'hidden', hidden_reason: 'term' });
    expect(await deckRow(clean.id)).toMatchObject({ status: 'ok' });
    expect(await deckRow(unshared)).toMatchObject({ status: 'ok' });
    expect(await d.rpc(unsharedOwner, 'share_deck', [unshared])).toEqual({
      ok: false,
      code: 'not_kid_safe',
      fields: [{ field: 'Title', category: 'drugs' }],
    });
    expect(await failure(d.as(clean.owner, `update ${S}.decks set title = 'grumbleweed' where id = $1`, [clean.id]))).toBe(
      'P0001 not_kid_safe | [{"field": "Title", "category": "drugs"}]',
    );
    expect(await d.rpc(ADMIN, 'admin_remove_blocked_term', ['GRUMBLEWEED'])).toEqual({ ok: true, term: 'grumbleweed', removed: true });
    expect(await d.rpc(ADMIN, 'admin_remove_blocked_term', ['grumbleweed'])).toEqual({ ok: true, term: 'grumbleweed', removed: false });
    expect(await failure(d.as(clean.owner, `update ${S}.decks set title = 'grumbleweed' where id = $1`, [clean.id]))).toBe('no error');
    // Removing the term restores nothing by itself: the hidden decks stay in admin_reports to restore (S3-1 (a)).
    expect(await deckRow(inTitle.id)).toMatchObject({ status: 'hidden' });
  });

  it('add_blocked_term refuses a term with fewer than two letters from a to z, and a bad category (S3-1 (b))', async () => {
    const before = await d.su<{ n: number }>(`select count(*)::int as n from ${S}.blocked_terms`);
    for (const t of ['Привет', '!!!', 'a', ' b ', '日本', '', null, 'x'.repeat(81)]) {
      expect(await d.rpc(ADMIN, 'admin_add_blocked_term', [t, 'profanity']), String(t)).toEqual({ ok: false, code: 'bad_term' });
    }
    expect(await d.rpc(ADMIN, 'admin_add_blocked_term', ['ab', 'rude'])).toEqual({ ok: false, code: 'bad_category' });
    expect(await d.rpc(ADMIN, 'admin_add_blocked_term', ['ab', null])).toEqual({ ok: false, code: 'bad_category' });
    expect(await d.su(`select count(*)::int as n from ${S}.blocked_terms`)).toEqual(before);
    expect(await d.rpc(ADMIN, 'admin_add_blocked_term', ['qq', 'profanity'])).toMatchObject({ ok: true, term: 'qq' });
    await d.rpc(ADMIN, 'admin_remove_blocked_term', ['qq']);
  });
});

describe('AC-18 deletion, and what 0001 touches', () => {
  it("deleting an auth.users row takes the person's people row, decks and their reports", async () => {
    const A = await person();
    const B = await person();
    const s = await sharedDeck(A);
    const b = await sharedDeck(B);
    await d.rpc(null, 'report_deck', [s.code, reporterId(1), 'spam', null]);
    await d.su('delete from auth.users where id = $1', [A]);
    expect(await d.su(`select * from ${S}.people where user_id = $1`, [A])).toEqual([]);
    expect(await d.su(`select * from ${S}.decks where user_id = $1`, [A])).toEqual([]);
    expect(await d.su(`select * from ${S}.reports where deck_id = $1`, [s.id])).toEqual([]);
    expect(await d.rpc(null, 'shared_deck', [b.code])).toMatchObject({ status: 'ok' });
    const fks = await d.su<{ t: string; del: string }>(
      `select c.conrelid::regclass::text as t, c.confdeltype as del from pg_constraint c
       where c.contype = 'f' and c.connamespace = $1::regnamespace and c.confrelid in ('auth.users'::regclass, '${S}.decks'::regclass) order by 1`,
      [S],
    );
    expect(fks).toEqual([
      { t: `${S}.decks`, del: 'c' },
      { t: `${S}.people`, del: 'c' },
      { t: `${S}.reports`, del: 'c' },
    ]);
  });

  it('creates, alters, grants and inserts only in app_share_a_deck, and creates no extension and writes nothing in platform', () => {
    const sql = MIGRATION.replace(/--[^\n]*/g, '').replace(/\$\$[\s\S]*?\$\$/g, '$$ body $$');
    const statements = sql.split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    expect(statements.length).toBeGreaterThan(50);
    for (const st of statements) {
      const lower = st.toLowerCase();
      expect(lower, st).not.toMatch(/create extension|force row level security|\bplatform\.|\bpublic\./);
      if (/^(create|alter|insert|grant|revoke|comment|drop)\b/.test(lower)) expect(lower, st).toMatch(/app_share_a_deck/);
      expect(lower, st).not.toMatch(/^(update|delete|truncate)\b/);
    }
    // The function bodies read platform.admins and platform.profiles and write nothing there.
    const bodies = MIGRATION.match(/\$\$[\s\S]*?\$\$/g) ?? [];
    for (const b of bodies) expect(b.toLowerCase(), b.slice(0, 80)).not.toMatch(/(insert into|update|delete from)\s+(platform|auth|public)\./);
    expect(MIGRATION).not.toMatch(/llm_apps/);
  });
});
