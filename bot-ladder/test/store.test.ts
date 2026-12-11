/**
 * AC-30 to AC-37 at the data layer: src/lib/store.ts through supabase-js against migration 0001 on a real Postgres
 * (PGlite, test/pglite-rest.ts), as two people (A and B), a teacher and a stranger, so row level security, the
 * grants, the triggers and the functions decide what is kept and refused, as on the live service.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256 } from '../src/core/sha256.ts';
import {
  exportFile,
  HANDLE_RULE,
  HANDLE_TAKEN,
  LABEL_RULE,
  MAX_SAVED_REPLAY_BYTES,
  messageFor,
  NAME_RULE,
  REPLAY_TOO_LARGE,
  SOURCE_TOO_LONG,
  supabaseStore,
  type BotStore,
  type StoreClient,
} from '../src/lib/store.ts';
import { PgRest, SCHEMA, tokenFor } from './pglite-rest.ts';

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const A = uid(0xa1);
const B = uid(0xb1);
const T = uid(0x71);
const HUMAN_LADDER = '00000000-0000-4000-a000-000000000001';

let rest: PgRest;
const clientFor = (who: string): StoreClient =>
  createClient('https://auth.example.test', 'anon-key', {
    db: { schema: SCHEMA },
    global: { fetch: rest.fetch() },
    accessToken: async () => tokenFor(who),
  }) as unknown as StoreClient;
const storeFor = (who: string): BotStore => supabaseStore(clientFor(who), who);
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;
const BOT = (n: number) => `function onTick(view, api) { /* ${n} */ }`;

beforeAll(async () => {
  rest = await PgRest.start();
  for (const u of [A, B, T]) await rest.addUser(u);
}, 60_000);
afterAll(async () => {
  await rest.db.close();
});
beforeEach(async () => {
  await su(`delete from ${SCHEMA}.ladders where kind = 'class'`);
  await su(`delete from ${SCHEMA}.bots where owner_id is not null`);
  await su(`delete from ${SCHEMA}.players`);
  await su(`delete from ${SCHEMA}.saved_replays`);
  await su(`delete from ${SCHEMA}.visits`);
});

describe('AC-30: the display name', () => {
  it('is null until chosen; a valid name is kept; one that differs only in case from another person\'s is refused, and nothing is saved', async () => {
    const a = storeFor(A);
    expect(await a.displayName()).toEqual({ ok: true, value: null });
    expect(await a.setDisplayName('Ann_1')).toEqual({ ok: true, value: 'Ann_1' });
    expect(await a.displayName()).toEqual({ ok: true, value: 'Ann_1' });
    const b = storeFor(B);
    expect(await b.setDisplayName('ann_1')).toEqual({ ok: false, message: HANDLE_TAKEN });
    expect(await b.displayName()).toEqual({ ok: true, value: null });
    // A can change its own name (an update, not a second row).
    expect(await a.setDisplayName('Ann-2')).toEqual({ ok: true, value: 'Ann-2' });
    expect(await su(`select handle from ${SCHEMA}.players`)).toEqual([{ handle: 'Ann-2' }]);
  });

  it('refuses an invalid name with the rule, in the page and in the database', async () => {
    const a = storeFor(A);
    for (const bad of ['ab', 'a'.repeat(21), 'ann smith', 'änn', 'a/b']) expect(await a.setDisplayName(bad), bad).toEqual({ ok: false, message: HANDLE_RULE });
    // The database's own check, past the page's.
    const { error } = await clientFor(A).from('players').insert({ handle: 'no way' });
    expect(messageFor(error, 'players')).toBe(HANDLE_RULE);
    expect(await su(`select * from ${SCHEMA}.players`)).toEqual([]);
  });
});

describe('AC-31: save with versions', () => {
  it('Save with a name makes version 1; changed source makes version 2; unchanged source adds nothing', async () => {
    const a = storeFor(A);
    const first = await a.saveNewBot('Rush', BOT(1));
    if (!first.ok) throw new Error(first.message);
    expect(first.value.bot.name).toBe('Rush');
    expect(first.value.version).toMatchObject({ version: 1, sourceSha256: sha256(BOT(1)) });
    const second = await a.saveVersion(first.value.bot.id, BOT(2));
    expect(second).toMatchObject({ ok: true, value: { version: 2 } });
    expect(await a.saveVersion(first.value.bot.id, BOT(2))).toEqual({ ok: true, value: 'unchanged' });
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bot_versions where owner_id = $1`, [A]))[0]).toEqual({ n: 2 });
    // The page's hash is the database's (UTF-8), also for text beyond ASCII.
    const u = await a.saveVersion(first.value.bot.id, '// ünïcode ✓\nfunction onTick() {}');
    expect(u).toMatchObject({ ok: true });
    expect(await a.saveVersion(first.value.bot.id, '// ünïcode ✓\nfunction onTick() {}')).toEqual({ ok: true, value: 'unchanged' });
  });

  it('a version\'s source can never be changed afterwards, even by its owner', async () => {
    const a = storeFor(A);
    const s = await a.saveNewBot('Fixed', BOT(1));
    if (!s.ok) throw new Error(s.message);
    const { error } = await clientFor(A).from('bot_versions').update({ source: BOT(9) }).eq('id', s.value.version.id).select('id');
    expect(error?.code).toBe('42501');
    expect(await a.readSource(s.value.version.id)).toEqual({ ok: true, value: BOT(1) });
  });
});

describe('AC-32: the limits, enforced in the database, and nothing else changes', () => {
  it('a source over 64 KB is refused with the limit, by the page and by the database', async () => {
    const a = storeFor(A);
    const big = `// ${'x'.repeat(65_536)}\nfunction onTick() {}`;
    expect(await a.saveNewBot('Big', big)).toEqual({ ok: false, message: SOURCE_TOO_LONG });
    const ok = await a.saveNewBot('Small', BOT(1));
    if (!ok.ok) throw new Error(ok.message);
    const { error } = await clientFor(A).from('bot_versions').insert({ bot_id: ok.value.bot.id, source: big });
    expect(messageFor(error, 'bot_versions')).toBe(SOURCE_TOO_LONG);
    // Exactly 64 KB is allowed (the nearest case).
    const edge = `${'/'.repeat(65_536 - 21)}\nfunction onTick() {}`;
    expect(new TextEncoder().encode(edge).length).toBe(65_536);
    expect(await a.saveVersion(ok.value.bot.id, edge)).toMatchObject({ ok: true, value: { version: 2 } });
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bots where owner_id = $1`, [A]))[0]).toEqual({ n: 1 });
  });

  it('10 bots a person: the 11th is refused with the limit, and no bot or version is added', async () => {
    const a = storeFor(A);
    for (let i = 0; i < 10; i++) await su(`insert into ${SCHEMA}.bots (owner_id, name) values ($1, $2)`, [A, `b${i}`]);
    expect(await a.saveNewBot('Eleven', BOT(1))).toEqual({ ok: false, message: 'You can have at most 10 bots.' });
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bots where owner_id = $1`, [A]))[0]).toEqual({ n: 10 });
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bot_versions where owner_id = $1`, [A]))[0]).toEqual({ n: 0 });
  });

  it('20 new versions a day: the 21st is refused with the limit; a new bot whose first version is refused is not kept', async () => {
    const a = storeFor(A);
    const s = await a.saveNewBot('Busy', BOT(0));
    if (!s.ok) throw new Error(s.message);
    for (let i = 1; i < 20; i++) expect((await a.saveVersion(s.value.bot.id, BOT(i))).ok).toBe(true);
    expect(await a.saveVersion(s.value.bot.id, BOT(20))).toEqual({ ok: false, message: 'You can save at most 20 new versions a day.' });
    expect(await a.saveNewBot('Another', BOT(21))).toEqual({ ok: false, message: 'You can save at most 20 new versions a day.' });
    expect((await su(`select name from ${SCHEMA}.bots where owner_id = $1`, [A])).map((r) => r.name)).toEqual(['Busy']);
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bot_versions where owner_id = $1`, [A]))[0]).toEqual({ n: 20 });
  });

  it('100 versions a bot: the 101st is refused with the limit', async () => {
    const a = storeFor(A);
    const s = await a.saveNewBot('Old', BOT(0));
    if (!s.ok) throw new Error(s.message);
    // 99 more on earlier days (the daily limit counts today's only).
    for (let i = 1; i < 100; i++) await su(`insert into ${SCHEMA}.bot_versions (bot_id, source) values ($1, $2)`, [s.value.bot.id, BOT(i)]);
    await su(`update ${SCHEMA}.bot_versions set created_at = now() - interval '2 days' where bot_id = $1`, [s.value.bot.id]);
    expect(await a.saveVersion(s.value.bot.id, BOT(100))).toEqual({ ok: false, message: 'A bot can have at most 100 versions.' });
  });

  it('a bot name of 1 to 40 characters without control characters', async () => {
    const a = storeFor(A);
    for (const bad of ['', 'x'.repeat(41), 'two\nlines']) expect(await a.saveNewBot(bad, BOT(1)), JSON.stringify(bad)).toEqual({ ok: false, message: NAME_RULE });
    expect((await a.saveNewBot('x'.repeat(40), BOT(1))).ok).toBe(true);
    const { error } = await clientFor(A).from('bots').insert({ name: 'x'.repeat(41) });
    expect(messageFor(error, 'bots')).toBe(NAME_RULE);
  });
});

describe('AC-33: My bots', () => {
  it('lists nothing for a new person; then each bot with its versions, newest first, and its ladder status', async () => {
    const a = storeFor(A);
    expect(await a.listBots()).toEqual({ ok: true, value: [] });
    const s = await a.saveNewBot('Ranger', BOT(1));
    if (!s.ok) throw new Error(s.message);
    await a.saveVersion(s.value.bot.id, BOT(2));
    const list = await a.listBots();
    if (!list.ok) throw new Error(list.message);
    expect(list.value).toHaveLength(1);
    expect(list.value[0]).toMatchObject({ name: 'Ranger', shareSource: false, ladderStatus: 'Not in a ladder' });
    expect(list.value[0].versions.map((v) => v.version)).toEqual([2, 1]);
    // Entered in the human ladder: the status names it.
    await clientFor(A).rpc('enter_ladder', { p_ladder: HUMAN_LADDER, p_version: list.value[0].versions[0].id });
    const again = await a.listBots();
    if (!again.ok) throw new Error(again.message);
    expect(again.value[0].ladderStatus).toMatch(/: pending$/);
    expect(again.value[0].ladderStatus).not.toBe('Not in a ladder');
    // B sees none of A's bots.
    expect(await storeFor(B).listBots()).toEqual({ ok: true, value: [] });
  });

  it('rename and delete: deleting removes its versions, entries and the matches they played', async () => {
    const a = storeFor(A);
    const s = await a.saveNewBot('Temp', BOT(1));
    if (!s.ok) throw new Error(s.message);
    expect(await a.renameBot(s.value.bot.id, 'Kept')).toEqual({ ok: true, value: 'Kept' });
    expect(await a.renameBot(s.value.bot.id, '')).toEqual({ ok: false, message: NAME_RULE });
    const entry = await clientFor(A).rpc('enter_ladder', { p_ladder: HUMAN_LADDER, p_version: s.value.version.id });
    expect(entry.error).toBeNull();
    const round = (await su<{ id: string }>(`insert into ${SCHEMA}.rounds (ladder_id) values ($1) returning id`, [HUMAN_LADDER]))[0].id;
    const house = (await su<{ id: string }>(`select v.id from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.house_key = 'idle'`))[0].id;
    await su(`insert into ${SCHEMA}.matches (round_id, ladder_id, a_version_id, b_version_id, map_id, seed, a_side_first, winner, ticks) values ($1, $2, $3, $4, 'open-field', 1, true, 'a', 10)`, [round, HUMAN_LADDER, s.value.version.id, house]);
    // B cannot rename or delete it (no row is reached).
    expect(await storeFor(B).renameBot(s.value.bot.id, 'Mine')).toEqual({ ok: false, message: 'Not found' });
    // Its page knows whose it is: its owner reads its name, anyone else nothing (bots_own).
    expect(await a.ownBotName(s.value.bot.id)).toEqual({ ok: true, value: 'Kept' });
    expect(await storeFor(B).ownBotName(s.value.bot.id)).toEqual({ ok: true, value: null });
    expect(await storeFor(B).deleteBot(s.value.bot.id)).toEqual({ ok: false, message: 'Not found' });
    expect(await a.deleteBot(s.value.bot.id)).toEqual({ ok: true, value: undefined });
    for (const t of ['bots', 'bot_versions', 'entries', 'matches']) {
      expect((await su(`select count(*)::int as n from ${SCHEMA}.${t} where ${t === 'matches' ? 'a_version_id' : t === 'bots' ? 'id' : t === 'entries' ? 'bot_id' : 'bot_id'} = $1`, [t === 'matches' ? s.value.version.id : s.value.bot.id]))[0], t).toEqual({ n: 0 });
    }
  });
});

describe('AC-34: Share source', () => {
  it('off (the default): only the owner reads a version; on: any signed-in person reads it through bot_source; a stranger never selects it', async () => {
    const a = storeFor(A);
    const b = storeFor(B);
    const s = await a.saveNewBot('Secret', BOT(7));
    if (!s.ok) throw new Error(s.message);
    const v = s.value.version.id;
    expect(await a.readSource(v)).toEqual({ ok: true, value: BOT(7) });
    expect(await b.readSource(v)).toEqual({ ok: false, message: 'Not found' });
    expect(await a.setShareSource(s.value.bot.id, true)).toEqual({ ok: true, value: true });
    expect(await b.readSource(v)).toEqual({ ok: true, value: BOT(7) });
    // No select policy lets a stranger read the row itself, shared or not.
    const direct = await clientFor(B).from('bot_versions').select('source').eq('id', v);
    expect(direct.data).toEqual([]);
    expect(await a.setShareSource(s.value.bot.id, false)).toEqual({ ok: true, value: false });
    expect(await b.readSource(v)).toEqual({ ok: false, message: 'Not found' });
    // B cannot switch it for A.
    expect(await b.setShareSource(s.value.bot.id, true)).toEqual({ ok: false, message: 'Not found' });
  });

  it('the teacher of a class ladder the version is entered in reads it while the entry is not withdrawn', async () => {
    const t = clientFor(T);
    const made = await t.rpc('create_class_ladder', { p_name: 'Period 3' });
    const ladder = made.data[0];
    expect((await clientFor(A).rpc('join_ladder', { p_code: ladder.join_code })).error).toBeNull();
    const s = await storeFor(A).saveNewBot('Homework', BOT(3));
    if (!s.ok) throw new Error(s.message);
    const entry = await clientFor(A).rpc('enter_ladder', { p_ladder: ladder.ladder_id, p_version: s.value.version.id });
    expect(entry.error).toBeNull();
    expect(await storeFor(T).readSource(s.value.version.id)).toEqual({ ok: true, value: BOT(3) });
    await clientFor(A).rpc('withdraw_entry', { p_entry: entry.data });
    expect(await storeFor(T).readSource(s.value.version.id)).toEqual({ ok: false, message: 'Not found' });
  });
});

describe('AC-35: saved replays', () => {
  const replay = { v: 1, note: 'a small stand-in replay' };
  it('saves with a label, lists, opens and deletes; B sees none of A\'s', async () => {
    const a = storeFor(A);
    const s = await a.saveReplay('My first win', replay);
    if (!s.ok) throw new Error(s.message);
    expect(s.value.label).toBe('My first win');
    expect(await a.listSavedReplays()).toMatchObject({ ok: true, value: [{ id: s.value.id, label: 'My first win' }] });
    expect(await a.openSavedReplay(s.value.id)).toEqual({ ok: true, value: replay });
    expect(await storeFor(B).listSavedReplays()).toEqual({ ok: true, value: [] });
    expect(await storeFor(B).openSavedReplay(s.value.id)).toEqual({ ok: false, message: 'Not found' });
    expect(await storeFor(B).deleteSavedReplay(s.value.id)).toEqual({ ok: false, message: 'Not found' });
    expect(await a.deleteSavedReplay(s.value.id)).toEqual({ ok: true, value: undefined });
    expect(await a.listSavedReplays()).toEqual({ ok: true, value: [] });
  });

  it('refuses a label outside 1 to 80 characters, a replay over 200 KB ("This replay was too large to keep") and a 51st replay', async () => {
    const a = storeFor(A);
    for (const bad of ['', ' ', 'x'.repeat(81), 'a\tb']) expect(await a.saveReplay(bad, replay), JSON.stringify(bad)).toEqual({ ok: false, message: LABEL_RULE });
    const huge = { v: 1, pad: 'x'.repeat(MAX_SAVED_REPLAY_BYTES) };
    expect(await a.saveReplay('Huge', huge)).toEqual({ ok: false, message: REPLAY_TOO_LARGE });
    // The database's own cap, past the page's check.
    const { error } = await clientFor(A).from('saved_replays').insert({ label: 'Huge', replay: huge });
    expect(error?.code).toBe('23514');
    // The database's real message, which names the table (R2.1-8 (3)): the size is told by the constraint's name.
    expect(error?.message).toContain('saved_replays_replay_check');
    expect(messageFor(error, 'saved_replays')).toBe(REPLAY_TOO_LARGE);
    const bad = await clientFor(A).from('saved_replays').insert({ label: 'a\tb', replay: {} });
    expect(bad.error?.message).toContain('saved_replays_label_check');
    expect(messageFor(bad.error, 'saved_replays')).toBe(LABEL_RULE);
    for (let i = 0; i < 50; i++) await su(`insert into ${SCHEMA}.saved_replays (user_id, label, replay) values ($1, $2, '{}')`, [A, `r${i}`]);
    expect(await a.saveReplay('One more', replay)).toEqual({ ok: false, message: 'You can keep at most 50 saved replays.' });
  });
});

describe('AC-36: Export my data', () => {
  it('holds the display name, bots, every version\'s source, saved replays, entries, memberships, the ladders taught and visits, and nothing of another person', async () => {
    const a = storeFor(A);
    await a.setDisplayName('Exporter');
    const s = await a.saveNewBot('Mine', BOT(11));
    if (!s.ok) throw new Error(s.message);
    await a.saveVersion(s.value.bot.id, BOT(12));
    await a.saveReplay('Kept', { v: 1 });
    await clientFor(A).rpc('enter_ladder', { p_ladder: HUMAN_LADDER, p_version: s.value.version.id });
    await a.touchVisit();
    const taught = await clientFor(A).rpc('create_class_ladder', { p_name: 'My class' });
    expect(taught.error).toBeNull();
    // B, with things of its own, in A's class.
    const b = storeFor(B);
    await b.setDisplayName('Other');
    const bs = await b.saveNewBot('Theirs', '// OTHER-PERSON-SOURCE\nfunction onTick() {}');
    if (!bs.ok) throw new Error(bs.message);
    await b.saveReplay('Their replay', { v: 1, who: 'OTHER-PERSON-REPLAY' });
    await clientFor(B).rpc('join_ladder', { p_code: taught.data[0].join_code });

    const out = await a.exportData(new Date('2026-12-02T10:00:00Z'));
    if (!out.ok) throw new Error(out.message);
    const d = out.value;
    expect(Object.keys(d).sort()).toEqual(['app', 'bots', 'displayName', 'entries', 'exportedAt', 'memberships', 'savedReplays', 'teaching', 'versions', 'visits'].sort());
    expect(d.displayName).toBe('Exporter');
    expect(d.bots).toHaveLength(1);
    expect((d.versions as { source: string }[]).map((v) => v.source)).toEqual([BOT(11), BOT(12)]);
    expect(d.savedReplays).toHaveLength(1);
    expect(d.entries).toHaveLength(1);
    expect(d.memberships).toEqual([expect.objectContaining({ role: 'teacher' })]);
    expect(d.teaching).toEqual([expect.objectContaining({ name: 'My class', join_code: expect.stringMatching(/^[A-Z0-9]{8}$/) })]);
    expect(d.visits).toHaveLength(1);
    const text = exportFile(d).text;
    for (const other of ['Other', 'Theirs', 'OTHER-PERSON-SOURCE', 'OTHER-PERSON-REPLAY', B, bs.value.bot.id]) expect(text, other).not.toContain(other);
    expect(exportFile(d).name).toBe('bot-ladder-export-2026-12-02.json');
  });
});

describe('AC-37: Delete all my data', () => {
  it('names the class ladders taught; then removes bots, versions, entries, saved replays, memberships, those ladders, visits and the display name; the account stays', async () => {
    const a = storeFor(A);
    await a.setDisplayName('Leaver');
    const s = await a.saveNewBot('Gone', BOT(1));
    if (!s.ok) throw new Error(s.message);
    await a.saveReplay('Gone too', { v: 1 });
    await clientFor(A).rpc('enter_ladder', { p_ladder: HUMAN_LADDER, p_version: s.value.version.id });
    await a.touchVisit();
    const taught = await clientFor(A).rpc('create_class_ladder', { p_name: 'Algebra bots' });
    await clientFor(B).rpc('join_ladder', { p_code: taught.data[0].join_code });
    const bs = await storeFor(B).saveNewBot('Student bot', BOT(2));
    if (!bs.ok) throw new Error(bs.message);
    await clientFor(B).rpc('enter_ladder', { p_ladder: taught.data[0].ladder_id, p_version: bs.value.version.id });

    expect(await a.taughtLadders()).toEqual({ ok: true, value: [{ id: taught.data[0].ladder_id, name: 'Algebra bots', students: 1 }] });
    // R2.1-7: a count that cannot be read fails the answer, so the confirmation never says "(0 students)".
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).includes('/rpc/class_members')
        ? new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500, headers: { 'content-type': 'application/json' } })
        : rest.fetch()(input, init)) as typeof fetch;
    const flaky = supabaseStore(createClient('https://auth.example.test', 'anon-key', { db: { schema: SCHEMA }, global: { fetch: failing }, accessToken: async () => tokenFor(A) }) as unknown as StoreClient, A);
    expect(await flaky.taughtLadders()).toEqual({ ok: false, message: 'Bot Ladder could not do that: boom' });
    expect(await a.deleteMyData()).toEqual({ ok: true, value: undefined });
    for (const [t, col] of [['players', 'user_id'], ['bots', 'owner_id'], ['bot_versions', 'owner_id'], ['entries', 'owner_id'], ['saved_replays', 'user_id'], ['ladder_members', 'user_id'], ['ladders', 'owner_id'], ['visits', 'user_id']]) {
      expect((await su(`select count(*)::int as n from ${SCHEMA}.${t} where ${col} = $1`, [A]))[0], t).toEqual({ n: 0 });
    }
    // The class ladder went with its students' entries there; B's bot itself stays.
    expect((await su(`select count(*)::int as n from ${SCHEMA}.entries where owner_id = $1`, [B]))[0]).toEqual({ n: 0 });
    expect((await su(`select count(*)::int as n from ${SCHEMA}.bots where owner_id = $1`, [B]))[0]).toEqual({ n: 1 });
    expect((await su(`select count(*)::int as n from auth.users where id = $1`, [A]))[0]).toEqual({ n: 1 });
    expect(await a.taughtLadders()).toEqual({ ok: true, value: [] });
  });
});

describe('the words for refusals', () => {
  it('maps the database\'s codes to plain words', () => {
    expect(messageFor(null)).toBe('Something went wrong. Try again.');
    expect(messageFor({ code: 'P0001', message: 'You can have at most 10 bots' })).toBe('You can have at most 10 bots.');
    expect(messageFor({ code: '42501', message: 'x' })).toBe('Sign in again, then try once more.');
    expect(messageFor({ message: 'Failed to fetch' })).toBe('Could not reach Bot Ladder. Check your connection and try again.');
    expect(messageFor({ code: 'XX000', message: 'boom' })).toBe('Bot Ladder could not do that: boom');
    expect(messageFor({ code: '23514', message: 'label' }, 'saved_replays')).toBe(LABEL_RULE);
  });

  it('a fetch that throws becomes the words, not an exception', async () => {
    const broken = createClient('https://auth.example.test', 'anon-key', {
      db: { schema: SCHEMA },
      global: { fetch: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch },
      accessToken: async () => tokenFor(A),
    }) as unknown as StoreClient;
    const s = supabaseStore(broken, A);
    // supabase-js tries a read again for a few seconds first.
    expect(await s.listBots()).toEqual({ ok: false, message: 'Could not reach Bot Ladder. Check your connection and try again.' });
    expect(await s.deleteMyData()).toEqual({ ok: false, message: 'Could not reach Bot Ladder. Check your connection and try again.' });
    await s.touchVisit();
  }, 30_000);
});
