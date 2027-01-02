/**
 * Milestone 1's pairing functions in PGlite, row by row against section 5's contract: AC-2 (a stranger), AC-3
 * (start_group), AC-4 (create_invite), AC-6 and AC-7 (preview_invite, accept_invite; the race is in
 * schema-race.test.ts), AC-8 (leave_group, remove_partner, and the together rows), AC-26 (touch_person), my_status
 * and admin_users.
 */
import { createHash } from 'node:crypto';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { failure, pairUp, S, startDb, titleItem, uid, type Db } from './db';

const A = uid(1);
const B = uid(2);
const C = uid(3);
const ADMIN2 = uid(4);
let d: Db;

async function clean() {
  await d.db.exec(`delete from ${S}.together; delete from ${S}.marks; delete from ${S}.invitations; delete from ${S}.members;
    delete from ${S}.groups; delete from ${S}.people; delete from ${S}.titles; delete from platform.admins; delete from platform.profiles; delete from auth.users`);
}
const count = async (sql: string, params: unknown[] = []) => Number((await d.su<{ n: number }>(sql, params))[0].n);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Every app row of a person, by table, as the owner sees them. */
async function rowsOf(who: string) {
  const out: Record<string, number> = {};
  for (const [t, col] of [['people', 'user_id'], ['members', 'user_id'], ['marks', 'user_id'], ['together', 'user_id'], ['groups', 'started_by'], ['invitations', 'user_id']])
    out[t] = await count(`select count(*) as n from ${S}.${t} where ${col} = $1`, [who]);
  return out;
}

beforeAll(async () => {
  d = await startDb();
});
beforeEach(clean);

describe('my_status', () => {
  it('answers a stranger with every field of the contract, and no count', async () => {
    await d.addUser(C);
    expect(await d.rpc(C, 'my_status')).toEqual({
      ok: true, me: C, member: false, starter: false, admin: false, partner: null, invite: null, has_marks: false,
      share: { titles_mine: false, titles_on: false, loved_mine: false, loved_on: false },
    });
  });

  it('names the partner by the profile, else full_name, else name, else "your partner"; never the email address', async () => {
    await pairUp(d, A, B);
    const partner = async () => ((await d.rpc<{ partner: { name: string } }>(A, 'my_status')).partner).name;
    expect(await partner()).toBe('your partner');
    await d.su(`update auth.users set raw_user_meta_data = '{"name": "Person Bee"}' where id = $1`, [B]);
    expect(await partner()).toBe('Person Bee');
    await d.su(`update auth.users set raw_user_meta_data = '{"name": "Person Bee", "full_name": "Person B Full"}' where id = $1`, [B]);
    expect(await partner()).toBe('Person B Full');
    await d.su(`insert into platform.profiles (id, email, display_name) values ($1, 'b@example.com', '  ')`, [B]);
    expect(await partner()).toBe('Person B Full');
    await d.su(`update platform.profiles set display_name = 'Person B' where id = $1`, [B]);
    expect(await partner()).toBe('Person B');
    expect(JSON.stringify(await d.rpc(A, 'my_status'))).not.toContain('@');
    // and B sees A's
    await d.addUser(A, { name: 'Person A' });
    expect(((await d.rpc<{ partner: { name: string } }>(B, 'my_status')).partner).name).toBe('Person A');
  });

  it('gives the starter the invitation time only, and has_marks for own marks only', async () => {
    await d.makeAdmin(A);
    await d.addUser(B);
    await d.rpc(A, 'start_group', [A]);
    const inv = await d.rpc<{ expires_at: string }>(A, 'create_invite', [A]);
    const s = await d.rpc<{ invite: { expires_at: string }; partner: unknown; starter: boolean }>(A, 'my_status');
    expect(s.invite).toEqual({ expires_at: inv.expires_at });
    expect(s.partner).toBeNull();
    expect(s.starter).toBe(true);
    // an expired invitation is not shown
    await d.su(`update ${S}.invitations set expires_at = now() - interval '1 second'`);
    expect((await d.rpc<{ invite: unknown }>(A, 'my_status')).invite).toBeNull();
    await d.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) values ($1, 'movie', 1, false)`, [B]);
    expect((await d.rpc<{ has_marks: boolean }>(A, 'my_status')).has_marks).toBe(false);
    expect((await d.rpc<{ has_marks: boolean }>(B, 'my_status')).has_marks).toBe(true);
  });

  it('reports the sharing switches as section 5 says: each own, and on only when both are', async () => {
    await pairUp(d, A, B);
    await d.su(`update ${S}.members set share_titles = true where user_id = $1`, [A]);
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: true, titles_on: false, loved_mine: false, loved_on: false });
    await d.su(`update ${S}.members set share_titles = true, share_loved = true where user_id = $1`, [B]);
    expect((await d.rpc<{ share: unknown }>(A, 'my_status')).share).toEqual({ titles_mine: true, titles_on: true, loved_mine: false, loved_on: false });
    expect((await d.rpc<{ share: unknown }>(B, 'my_status')).share).toEqual({ titles_mine: true, titles_on: true, loved_mine: true, loved_on: false });
  });
});

describe('AC-2: a signed-in person who is neither member nor admin', () => {
  it('gets not_member from every function outside the non-member list, and writes nothing anywhere', async () => {
    await pairUp(d, A, B);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }]]);
    await d.addUser(C);
    await d.rpc(C, 'touch_person');
    const before = await d.su(`select (select count(*) from ${S}.marks) m, (select count(*) from ${S}.titles) t, (select count(*) from ${S}.members) mb, (select count(*) from ${S}.groups) g, (select count(*) from ${S}.invitations) i`);
    const calls: [string, unknown[]][] = [
      ['create_invite', [C]], ['leave_group', [C]], ['remove_partner', [C]],
      ['set_marks', [C, [{ media: 'movie', id: 2, seen: true, rating: 4, skipped: false, title: titleItem(2) }]]],
      ['tap_marks', [C, [{ media: 'movie', id: 3, seen: true, title: titleItem(3) }]]],
      ['my_marks', [[{ media: 'movie', id: 1 }]]], ['next_to_rate', ['movie', 20]], ['both_liked', [null, 0, 60, null]],
    ];
    for (const [fn, args] of calls) expect([fn, await d.rpc(C, fn, args)]).toEqual([fn, { ok: false, error: 'not_member' }]);
    // the non-member list answers without not_member
    expect(await d.rpc(C, 'start_group', [C])).toEqual({ ok: false, error: 'not_admin' });
    expect(await d.rpc(C, 'admin_users')).toEqual({ ok: false, error: 'not_admin' });
    expect(await d.rpc(C, 'preview_invite', ['0'.repeat(24)])).toEqual({ ok: false, error: 'invalid_code' });
    expect(await d.rpc(C, 'accept_invite', [C, '0'.repeat(24)])).toEqual({ ok: false, error: 'invalid_code' });
    expect((await d.rpc<{ member: boolean }>(C, 'my_status')).member).toBe(false);
    expect(await d.su(`select (select count(*) from ${S}.marks) m, (select count(*) from ${S}.titles) t, (select count(*) from ${S}.members) mb, (select count(*) from ${S}.groups) g, (select count(*) from ${S}.invitations) i`)).toEqual(before);
    // the only app row for this person is their row in people
    expect(await rowsOf(C)).toEqual({ people: 1, members: 0, marks: 0, together: 0, groups: 0, invitations: 0 });
  });

  it('reads no other person\'s row directly and writes nothing with a direct insert, update or delete', async () => {
    await pairUp(d, A, B);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }]]);
    await d.rpc(A, 'touch_person');
    await d.addUser(C);
    for (const t of ['people', 'members', 'marks']) expect([t, (await d.as(C, `select * from ${S}.${t}`)).length]).toEqual([t, 0]);
    const writes = [
      `insert into ${S}.marks (user_id, media, tmdb_id, seen) values ('${C}', 'movie', 9, true)`,
      `insert into ${S}.people (user_id) values ('${C}')`,
      `insert into ${S}.members (user_id, group_id) select '${C}', id from ${S}.groups`,
      `update ${S}.marks set rating = 1`,
      `update ${S}.people set last_seen = now()`,
      `delete from ${S}.marks`,
      `delete from ${S}.members`,
      `insert into ${S}.titles (media, tmdb_id) values ('movie', 9)`,
      `update ${S}.titles set name = 'x'`,
      `delete from ${S}.invitations`,
      `insert into ${S}.together (user_id, with_user, media, tmdb_id) values ('${C}', '${A}', 'movie', 1)`,
      `insert into ${S}.groups (started_by) values ('${C}')`,
    ];
    for (const w of writes) expect([w, await failure(d.as(C, w))]).toEqual([w, expect.stringMatching(/^42501 /)]);
    // a member cannot write directly either
    expect(await failure(d.as(A, `update ${S}.marks set rating = 4`))).toMatch(/^42501 /);
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(1);
    expect(await rowsOf(C)).toEqual({ people: 0, members: 0, marks: 0, together: 0, groups: 0, invitations: 0 });
  });
});

describe('AC-3: start_group', () => {
  it('makes one group with the admin as starter and only member; again is already_member and changes nothing', async () => {
    await d.makeAdmin(A);
    expect(await d.rpc(A, 'start_group', [A])).toEqual({ ok: true });
    const g = await d.su<{ id: string; started_by: string; max_members: number }>(`select id, started_by, max_members from ${S}.groups`);
    expect(g).toEqual([{ id: expect.any(String), started_by: A, max_members: 2 }]);
    expect(await d.su(`select user_id, group_id from ${S}.members`)).toEqual([{ user_id: A, group_id: g[0].id }]);
    expect(await d.rpc(A, 'start_group', [A])).toEqual({ ok: false, error: 'already_member' });
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(1);
    expect(await count(`select count(*) as n from ${S}.members`)).toBe(1);
  });

  it('answers not_admin to a non-admin, already_member to an admin who joined someone, session_changed for another p_me', async () => {
    await d.addUser(C);
    expect(await d.rpc(C, 'start_group', [C])).toEqual({ ok: false, error: 'not_admin' });
    await pairUp(d, A, ADMIN2);
    await d.makeAdmin(ADMIN2);
    expect(await d.rpc(ADMIN2, 'start_group', [ADMIN2])).toEqual({ ok: false, error: 'already_member' });
    await d.makeAdmin(C);
    expect(await d.rpc(C, 'start_group', [A])).toEqual({ ok: false, error: 'session_changed' });
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(1);
  });
});

describe('AC-4: create_invite', () => {
  it('answers a 24-hex code and a time 7 days on; the database holds only the code\'s SHA-256', async () => {
    await d.makeAdmin(A);
    await d.rpc(A, 'start_group', [A]);
    const r = await d.rpc<{ ok: boolean; code: string; expires_at: string }>(A, 'create_invite', [A]);
    expect(Object.keys(r).sort()).toEqual(['code', 'expires_at', 'ok']);
    expect(r.code).toMatch(/^[0-9a-f]{24}$/);
    const inv = await d.su<{ code_hash: string; days: number; user_id: string }>(`select code_hash, (extract(epoch from expires_at - created_at) / 86400)::float8 as days, user_id from ${S}.invitations`);
    expect(inv).toEqual([{ code_hash: sha(r.code), days: 7, user_id: A }]);
    expect(Math.abs(Date.parse(r.expires_at) - Date.now() - 7 * 86400e3)).toBeLessThan(60e3);
    // the code itself is stored nowhere in the schema
    const dump = JSON.stringify(await d.su(`select * from ${S}.invitations`)) + JSON.stringify(await d.su(`select * from ${S}.groups`));
    expect(dump).not.toContain(r.code);
  });

  it('voids the invitation before: a new one replaces it, and the old code is invalid_code', async () => {
    await d.makeAdmin(A);
    await d.addUser(B);
    await d.rpc(A, 'start_group', [A]);
    const first = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    const second = await d.rpc<{ code: string }>(A, 'create_invite', [A]);
    expect(second.code).not.toBe(first.code);
    expect(await count(`select count(*) as n from ${S}.invitations`)).toBe(1);
    expect(await d.rpc(B, 'preview_invite', [first.code])).toEqual({ ok: false, error: 'invalid_code' });
    expect(await d.rpc(B, 'accept_invite', [B, first.code])).toEqual({ ok: false, error: 'invalid_code' });
    expect(await d.rpc(B, 'preview_invite', [second.code])).toMatchObject({ ok: true });
  });

  it('refuses a member who is not the starter (not_starter), a full pair (group_full) and a stranger (not_member)', async () => {
    await pairUp(d, A, B);
    expect(await d.rpc(B, 'create_invite', [B])).toEqual({ ok: false, error: 'not_starter' });
    expect(await d.rpc(A, 'create_invite', [A])).toEqual({ ok: false, error: 'group_full' });
    await d.addUser(C);
    expect(await d.rpc(C, 'create_invite', [C])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'create_invite', [B])).toEqual({ ok: false, error: 'session_changed' });
    expect(await count(`select count(*) as n from ${S}.invitations`)).toBe(0);
  });
});

describe('AC-6, AC-7: preview_invite and accept_invite', () => {
  async function invited() {
    await d.makeAdmin(A);
    await d.addUser(A, { name: 'Person A' });
    await d.addUser(B);
    await d.addUser(C);
    await d.rpc(A, 'start_group', [A]);
    return (await d.rpc<{ code: string }>(A, 'create_invite', [A])).code;
  }

  it('names the inviter to the code\'s holder, reading the code without case, spaces or dashes, and joins nobody', async () => {
    const code = await invited();
    const spaced = `${code.slice(0, 4).toUpperCase()} ${code.slice(4, 12)}-${code.slice(12)}`;
    expect(await d.rpc(B, 'preview_invite', [code])).toEqual({ ok: true, me: B, inviter_name: 'Person A' });
    expect(await d.rpc(B, 'preview_invite', [spaced])).toEqual({ ok: true, me: B, inviter_name: 'Person A' });
    expect(await count(`select count(*) as n from ${S}.members`)).toBe(1);
    expect(await d.rpc(B, 'accept_invite', [B, spaced])).toEqual({ ok: true });
    expect((await d.su<{ user_id: string }>(`select user_id from ${S}.members order by joined_at, user_id`)).map((r) => r.user_id).sort()).toEqual([A, B].sort());
    // the invitation is used up
    expect(await count(`select count(*) as n from ${S}.invitations`)).toBe(0);
    // each sees the other's name
    // the name and an opaque key: two partners are told apart even with the same name (R1.2-1, CR-9)
    const hex = expect.stringMatching(/^[0-9a-f]{64}$/);
    const ofB = (await d.rpc<{ partner: { name: string; key: string } }>(B, 'my_status')).partner;
    const ofA = (await d.rpc<{ partner: { name: string; key: string } }>(A, 'my_status')).partner;
    expect(ofB).toEqual({ name: 'Person A', key: hex });
    expect(ofA).toEqual({ name: 'your partner', key: hex });
    expect(ofA.key).not.toBe(ofB.key);
    // both functions give the same key for one partner
    expect((await d.rpc<{ partner: unknown }>(A, 'both_liked', [null, 0, 60, null])).partner).toEqual(ofA);
  });

  it('CR-9: the partner\'s key changes when the partner leaves and joins again, and not with the session\'s time zone', async () => {
    const code = await invited();
    await d.rpc(B, 'accept_invite', [B, code]);
    const keyNow = async () => {
      const s = (await d.rpc<{ partner: { key: string } }>(A, 'my_status')).partner.key;
      const l = (await d.rpc<{ partner: { key: string } }>(A, 'both_liked', [null, 0, 60, null])).partner.key;
      expect(l).toBe(s);
      return s;
    };
    const first = await keyNow();
    // the same under two session time zones, though the join time's text differs between them
    const asText = async () => (await d.su<{ t: string }>(`select joined_at::text as t from ${S}.members where user_id = $1`, [B]))[0].t;
    await d.db.exec(`set timezone to 'Pacific/Kiritimati'`);
    const textFar = await asText();
    const keyFar = await keyNow();
    await d.db.exec(`set timezone to 'America/Los_Angeles'`);
    const textWest = await asText();
    const keyWest = await keyNow();
    await d.db.exec(`reset timezone`);
    expect(textFar).not.toBe(textWest);
    expect([keyFar, keyWest]).toEqual([first, first]);
    // B leaves and joins again: another membership, another key
    await d.rpc(B, 'leave_group', [B]);
    const again = (await d.rpc<{ code: string }>(A, 'create_invite', [A])).code;
    expect(await d.rpc(B, 'accept_invite', [B, again])).toEqual({ ok: true });
    const second = await keyNow();
    expect(second).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
  });

  it('answers invalid_code for a used, replaced, expired or unknown code, and for text that is no code', async () => {
    const code = await invited();
    await d.rpc(B, 'accept_invite', [B, code]);
    expect(await d.rpc(C, 'preview_invite', [code])).toEqual({ ok: false, error: 'invalid_code' }); // used
    expect(await d.rpc(C, 'accept_invite', [C, code])).toEqual({ ok: false, error: 'invalid_code' });
    await d.su(`update ${S}.groups set max_members = 3`);
    const next = (await d.rpc<{ code: string }>(A, 'create_invite', [A])).code;
    await d.su(`update ${S}.invitations set expires_at = now() - interval '1 second'`);
    expect(await d.rpc(C, 'preview_invite', [next])).toEqual({ ok: false, error: 'invalid_code' }); // older than 7 days
    expect(await d.rpc(C, 'accept_invite', [C, next])).toEqual({ ok: false, error: 'invalid_code' });
    for (const junk of ['f'.repeat(24), 'x'.repeat(24), code.slice(0, 23), `${code}0`, '', ' '.repeat(101) + code, null])
      expect([junk, await d.rpc(C, 'accept_invite', [C, junk])]).toEqual([junk, { ok: false, error: 'invalid_code' }]);
    expect(await count(`select count(*) as n from ${S}.members where user_id = $1`, [C])).toBe(0);
  });

  it('answers already_member to a member, group_full to a full pair, session_changed for another p_me', async () => {
    const code = await invited();
    expect(await d.rpc(A, 'preview_invite', [code])).toEqual({ ok: false, error: 'already_member' });
    expect(await d.rpc(A, 'accept_invite', [A, code])).toEqual({ ok: false, error: 'already_member' });
    expect(await d.rpc(B, 'accept_invite', [C, code])).toEqual({ ok: false, error: 'session_changed' });
    // a full pair: the starter cannot make an invitation, and one made before the pair filled is refused
    await d.su(`update ${S}.groups set max_members = 3`);
    await d.rpc(B, 'accept_invite', [B, code]);
    const third = (await d.rpc<{ code: string }>(A, 'create_invite', [A])).code;
    await d.su(`update ${S}.groups set max_members = 2`);
    expect(await d.rpc(C, 'accept_invite', [C, third])).toEqual({ ok: false, error: 'group_full' });
    expect(await count(`select count(*) as n from ${S}.members`)).toBe(2);
  });
});

describe('AC-8: leave_group and remove_partner', () => {
  async function withTogether() {
    await pairUp(d, A, B);
    await d.rpc(A, 'tap_marks', [A, [{ media: 'movie', id: 1, seen: true, title: titleItem(1) }]]);
    await d.rpc(B, 'tap_marks', [B, [{ media: 'movie', id: 1, seen: true, title: null }, { media: 'tv', id: 2, seen: true, title: null }]]);
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1), ($2, $1, 'movie', 1), ($2, $1, 'tv', 2)`, [A, B]);
  }
  const together = () => count(`select count(*) as n from ${S}.together`);

  it('the joined person leaves: both lose the pair at once, the starter keeps the group and can invite again, marks stay', async () => {
    await withTogether();
    expect(await d.rpc(B, 'leave_group', [B])).toEqual({ ok: true });
    expect(await together()).toBe(0);
    expect(await d.rpc(B, 'both_liked', [null, 0, 60, null])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'both_liked', [null, 0, 60, null])).toMatchObject({ ok: true, items: [], more: false });
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(1);
    expect((await d.rpc<{ partner: unknown; starter: boolean }>(A, 'my_status'))).toMatchObject({ partner: null, starter: true });
    expect(await d.rpc(A, 'create_invite', [A])).toMatchObject({ ok: true });
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(3);
    expect(await d.rpc(B, 'leave_group', [B])).toEqual({ ok: false, error: 'not_member' });
  });

  it('the starter removes the other: the same, and remove again is no_partner', async () => {
    await withTogether();
    expect(await d.rpc(B, 'remove_partner', [B])).toEqual({ ok: false, error: 'not_starter' });
    expect(await d.rpc(A, 'remove_partner', [A])).toEqual({ ok: true });
    expect(await together()).toBe(0);
    expect(await d.rpc(B, 'both_liked', [null, 0, 60, null])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'both_liked', [null, 0, 60, null])).toMatchObject({ ok: true, items: [] });
    expect(await d.rpc(A, 'remove_partner', [A])).toEqual({ ok: false, error: 'no_partner' });
    expect(await d.rpc(A, 'create_invite', [A])).toMatchObject({ ok: true });
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(3);
    expect(await d.rpc(A, 'remove_partner', [B])).toEqual({ ok: false, error: 'session_changed' });
  });

  it('the starter leaves: the group, its invitation and every membership go; marks stay', async () => {
    await withTogether();
    await d.su(`update ${S}.groups set max_members = 3`);
    await d.rpc(A, 'create_invite', [A]);
    expect(await d.rpc(A, 'leave_group', [A])).toEqual({ ok: true });
    expect(await count(`select count(*) as n from ${S}.groups`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.members`)).toBe(0);
    expect(await count(`select count(*) as n from ${S}.invitations`)).toBe(0);
    expect(await together()).toBe(0);
    expect(await count(`select count(*) as n from ${S}.marks`)).toBe(3);
    for (const who of [A, B]) expect(await d.rpc(who, 'both_liked', [null, 0, 60, null])).toEqual({ ok: false, error: 'not_member' });
    expect(await d.rpc(A, 'leave_group', [B])).toEqual({ ok: false, error: 'session_changed' });
  });

  it('leaves the together rows of another pair alone', async () => {
    await withTogether();
    await pairUp(d, C, ADMIN2);
    await d.rpc(C, 'tap_marks', [C, [{ media: 'movie', id: 1, seen: true, title: null }]]);
    await d.su(`insert into ${S}.together (user_id, with_user, media, tmdb_id) values ($1, $2, 'movie', 1)`, [C, ADMIN2]);
    await d.rpc(B, 'leave_group', [B]);
    expect(await d.su(`select user_id from ${S}.together`)).toEqual([{ user_id: C }]);
  });
});

describe('AC-26: touch_person', () => {
  it('records first and last seen, last seen at most once an hour', async () => {
    await d.addUser(A);
    expect(await d.rpc(A, 'touch_person')).toEqual({ ok: true });
    const first = await d.su<{ first_seen: Date; last_seen: Date }>(`select first_seen, last_seen from ${S}.people`);
    await d.su(`update ${S}.people set first_seen = now() - interval '3 days', last_seen = now() - interval '59 minutes'`);
    await d.rpc(A, 'touch_person');
    const within = await d.su<{ age: number }>(`select (extract(epoch from now() - last_seen) / 60)::float8 as age from ${S}.people`);
    expect(Math.round(within[0].age)).toBe(59);
    await d.su(`update ${S}.people set last_seen = now() - interval '61 minutes'`);
    await d.rpc(A, 'touch_person');
    const after = await d.su<{ age: number; first_age: number }>(`select extract(epoch from now() - last_seen)::float8 as age, (extract(epoch from now() - first_seen) / 86400)::float8 as first_age from ${S}.people`);
    expect(after[0].age).toBeLessThan(5);
    expect(Math.round(after[0].first_age)).toBe(3);
    expect(first).toHaveLength(1);
    // a person reads their own row only
    await d.addUser(B);
    await d.rpc(B, 'touch_person');
    expect((await d.as<{ user_id: string }>(A, `select user_id from ${S}.people`)).map((r) => r.user_id)).toEqual([A]);
  });
});

describe('admin_users', () => {
  it('lists who signed in, newest first, with email, name and times only; not_admin for anyone else', async () => {
    await d.makeAdmin(A);
    await d.addUser(B, { email: 'b@example.com', name: 'Person B' });
    await d.addUser(C, { email: 'c@example.com' });
    for (const who of [A, B, C]) await d.rpc(who, 'touch_person');
    await d.su(`update ${S}.people set last_seen = now() - interval '2 days' where user_id = $1`, [B]);
    await d.su(`update ${S}.people set last_seen = now() - interval '1 day' where user_id = $1`, [A]);
    const r = await d.rpc<{ ok: boolean; me: string; users: Record<string, unknown>[] }>(A, 'admin_users');
    expect(r.me).toBe(A);
    expect(r.users.map((u) => u.email)).toEqual(['c@example.com', '0001@example.com', 'b@example.com']);
    expect(r.users[2]).toEqual({ email: 'b@example.com', display_name: 'Person B', first_seen: expect.any(String), last_seen: expect.any(String) });
    expect(await d.rpc(B, 'admin_users')).toEqual({ ok: false, error: 'not_admin' });
  });
});
