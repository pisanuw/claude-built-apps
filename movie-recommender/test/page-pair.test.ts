// @vitest-environment jsdom
/**
 * The page's pairing screens under jsdom, over the real supabase-js client and migration 0001 (test/page-world.ts):
 * AC-1 (the signed-out home requests nothing of the app), AC-2 (a stranger), AC-3 (Start your pair), AC-4 (Invite),
 * AC-5 (the code leaves the address bar and waits up to an hour, across a reload and a new tab), AC-6 (Accept), AC-7
 * (a refused code), AC-8 (Leave, Remove) and AC-26 (touch_person on a page load with a session and on each sign-in of
 * a new person).
 */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { button, click, makeWorld, until, type PersonInfo, type World } from './page-world';
import { INVITE_KEY, INVITE_MAX_MS } from '../src/core/invite';
import { acceptText, PROMISE, T } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
const C: PersonInfo = { id: uid(3), email: 'person.c@example.com', name: 'Person C' };
let w: World;

beforeEach(async () => {
  window.localStorage.clear();
  history.replaceState(null, '', '/');
  w = await makeWorld();
});
afterEach(() => w.app.stop());

const main = () => w.root.querySelector('main')!;
const signedInAs = async (p: PersonInfo, wait: string) => {
  await w.signIn(p);
  await until(() => w.text().includes(wait), wait);
};

describe('AC-1: the signed-out home', () => {
  it('shows the name, one sentence, a labelled sample of two joined stubs and the two sign-in buttons; asks nothing of the app', async () => {
    w.app.start();
    await until(() => w.text().includes('What have you both liked?'));
    expect(w.root.querySelector('.brand')?.textContent).toBe('Movie Recommender');
    expect(w.text()).toContain(PROMISE);
    expect(PROMISE).toMatch(/private/);
    const sample = w.root.querySelector('.sample')!;
    expect(sample.querySelector('.sample-tag')?.textContent).toBe('Sample');
    expect(sample.querySelectorAll('.stub-half')).toHaveLength(2);
    expect(sample.textContent).toContain('invented title');
    await until(() => !!w.root.querySelector('.hw-signin-google'), 'the Google button');
    expect(w.root.querySelector('.hw-signin-google')?.textContent).toMatch(/Sign in with Google/);
    expect(w.root.querySelector('.hw-signin-magic')?.textContent).toMatch(/Email code/);
    expect(w.apiCalls).toEqual([]);
    expect(w.rest.calls).toEqual([]);
    expect(w.root.querySelector('a[href="#/about"]')).not.toBeNull();
  });
});

describe('AC-2, AC-3: a stranger, and an admin who starts the pair', () => {
  it('tells a stranger the app is private, asks for a code and offers Sign out; writes only their people row', async () => {
    await w.add(C);
    w.app.start();
    await signedInAs(C, T.privateHeading);
    expect(w.root.querySelector<HTMLLabelElement>('label[for="invite-code"]')?.textContent).toBe('Invitation code');
    expect(button(main(), 'Sign out')).not.toBeNull();
    expect(button(main(), T.startPair)).toBeNull();
    expect(w.root.querySelector('nav')!.hidden).toBe(true);
    const rows = await w.rest.su(`select (select count(*) from ${S}.people where user_id = $1)::int p, (select count(*) from ${S}.marks where user_id = $1)::int m, (select count(*) from ${S}.members where user_id = $1)::int mb`, [C.id]);
    expect(rows).toEqual([{ p: 1, m: 0, mb: 0 }]);
    expect(w.apiCalls).toEqual([]);
    const type = (v: string) => {
      const input = w.root.querySelector<HTMLInputElement>('#invite-code')!;
      input.value = v;
      input.dispatchEvent(new Event('input'));
    };
    type('nope');
    click(button(main(), 'Use code'));
    await until(() => w.text().includes('That is not an invitation code.'));
    type('ab'.repeat(12));
    click(button(main(), 'Use code'));
    await until(() => w.text().includes(T.invalidCode));
    click(button(main(), 'Sign out'));
    await until(() => w.text().includes('What have you both liked?'));
  });

  it('lets an admin press "Start your pair", then shows Invite', async () => {
    await w.add(A, true);
    w.app.start();
    await signedInAs(A, T.startPair);
    click(button(main(), T.startPair));
    await until(() => w.text().includes('Invite the other person'));
    expect(await w.rest.su(`select started_by from ${S}.groups`)).toEqual([{ started_by: A.id }]);
    expect(w.text()).toContain(T.noInvite);
    expect(w.root.querySelector('nav')!.hidden).toBe(false);
  });
});

describe('AC-4 to AC-7: invite and accept', () => {
  async function invite(): Promise<{ link: string; code: string }> {
    await w.add(A, true);
    await w.add(B);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    w.app.start();
    await signedInAs(A, 'Invite the other person');
    click(button(main(), T.invite));
    await until(() => !!w.root.querySelector('.invite-link'));
    const link = w.root.querySelector<HTMLInputElement>('.invite-link')!.value;
    const code = w.root.querySelector('.invite-code')!.textContent!;
    return { link, code };
  }

  it('shows a link ending #invite=<code>, the code, a copy button and "valid for 7 days"; the database holds only the hash', async () => {
    const { link, code } = await invite();
    expect(link).toBe(`${location.origin}${location.pathname}#invite=${code}`);
    expect(code).toMatch(/^[0-9a-f]{24}$/);
    expect(w.text()).toContain(T.valid);
    click(button(main(), 'Copy link'));
    await until(() => !!button(main(), 'Copied'));
    const hash = createHash('sha256').update(code).digest('hex');
    expect(await w.rest.su(`select code_hash from ${S}.invitations`)).toEqual([{ code_hash: hash }]);
    click(button(main(), T.newInvite));
    await until(() => !!w.root.querySelector('.invite-code') && w.root.querySelector('.invite-code')!.textContent !== code);
    expect(await w.rest.rpc(B.id, 'preview_invite', { p_code: code })).toEqual({ ok: false, error: 'invalid_code' });
  });

  it('AC-5: takes the code out of the address bar, names nobody, and keeps it across Google\'s return and a new tab for at most 1 hour', async () => {
    const { code } = await invite();
    await w.signOut();
    await until(() => w.text().includes('What have you both liked?'));
    history.replaceState(null, '', `/#invite=${code}`);
    w.newPage().start();
    await until(() => w.text().includes(T.haveInvitation));
    expect(location.hash).toBe('');
    expect(location.href).not.toContain(code);
    expect(w.text()).not.toContain('Person A');
    expect(JSON.parse(localStorage.getItem(INVITE_KEY)!).code).toBe(code);
    // Google's round trip comes back to this tab as a new page load, signed in; an emailed link opens a new tab: the same
    await w.signIn(B);
    w.newPage().start();
    await until(() => w.text().includes('Person A invites you'));
    expect(localStorage.getItem(INVITE_KEY)).not.toBeNull();
    localStorage.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() - INVITE_MAX_MS - 1 }));
    w.newPage().start();
    await until(() => w.text().includes(T.privateHeading));
    expect(localStorage.getItem(INVITE_KEY)).toBeNull();
  });

  it('AC-6: shows who invites, what pairing shares, Accept and No thanks; nothing joins before Accept; then each sees the other\'s name', async () => {
    const { code } = await invite();
    await w.signOut();
    await until(() => w.text().includes('What have you both liked?'));
    history.replaceState(null, '', `/#invite=${code}`);
    w.newPage().start();
    await until(() => w.text().includes(T.haveInvitation));
    await w.signIn(B);
    await until(() => w.text().includes('Person A invites you'));
    for (const p of acceptText('Person A')) expect(w.text()).toContain(p);
    expect(w.text()).toContain('when you first and last used it');
    expect(button(main(), 'No thanks')).not.toBeNull();
    expect(await w.rest.su(`select count(*)::int n from ${S}.members`)).toEqual([{ n: 1 }]);
    click(button(main(), 'Accept'));
    await until(() => w.text().includes('Tap what you have seen'));
    expect(localStorage.getItem(INVITE_KEY)).toBeNull();
    location.hash = '#/pair';
    await until(() => w.text().includes('You and Person A.'));
    await w.signIn(A);
    await until(() => w.text().includes('You and Person B.'));
  });

  it('AC-6, AC-7: a used code is refused with the message; "No thanks" joins nobody', async () => {
    const { code } = await invite();
    await w.add(C);
    await w.rest.rpc(B.id, 'accept_invite', { p_me: B.id, p_code: code });
    localStorage.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() }));
    await w.signIn(C);
    await until(() => w.text().includes(T.invalidCode));
    expect(localStorage.getItem(INVITE_KEY)).toBeNull();
    await w.rest.su(`update ${S}.groups set max_members = 3`);
    const next = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    localStorage.setItem(INVITE_KEY, JSON.stringify({ code: next.code, at: Date.now() }));
    w.newPage().start();
    await until(() => w.text().includes('Person A invites you'));
    click(button(main(), 'No thanks'));
    await until(() => w.text().includes(T.privateHeading));
    expect(localStorage.getItem(INVITE_KEY)).toBeNull();
    expect(await w.rest.su(`select count(*)::int n from ${S}.members where user_id = $1`, [C.id])).toEqual([{ n: 0 }]);
  });
});

describe('AC-8: leave and remove on the page', () => {
  async function paired() {
    await w.rest.pair(A.id, B.id);
    w.people.push(A, B);
    const t = { name: 'Invented Five', originalName: 'Invented Five', year: 1995, poster: null, language: 'en', genreIds: [], voteCount: 5 };
    await w.rest.rpc(A.id, 'set_marks', { p_me: A.id, p_items: [{ media: 'movie', id: 5, seen: true, rating: 4, skipped: false, title: t }] });
    await w.rest.rpc(B.id, 'set_marks', { p_me: B.id, p_items: [{ media: 'movie', id: 5, seen: true, rating: 4, skipped: false, title: null }] });
  }

  it('the joined person leaves: both lose Both liked at once; the starter can invite again; marks stay', async () => {
    await paired();
    history.replaceState(null, '', '/#/pair');
    w.app.start();
    await signedInAs(B, 'You and Person A.');
    click(button(main(), 'Leave the pair'));
    await until(() => !!button(main(), 'Cancel'));
    click(main().querySelector('.button.danger'));
    await until(() => w.text().includes(T.privateHeading));
    expect(await w.rest.rpc(B.id, 'both_liked', { p_media: null, p_offset: 0, p_limit: 60, p_language: null })).toEqual({ ok: false, error: 'not_member' });
    expect(await w.rest.rpc(A.id, 'both_liked', { p_media: null, p_offset: 0, p_limit: 60, p_language: null })).toMatchObject({ ok: true, items: [] });
    await w.signIn(A);
    await until(() => w.text().includes('Invite the other person'));
    expect((await w.marksOf(B.id)).length).toBe(1);
  });

  it('the starter removes the other, and the starter leaving ends the pair for both', async () => {
    await paired();
    history.replaceState(null, '', '/#/pair');
    w.app.start();
    await signedInAs(A, 'You and Person B.');
    click(button(main(), 'Remove Person B'));
    await until(() => !!button(main(), 'Cancel'));
    click(button(main(), 'Cancel'));
    await until(() => !button(main(), 'Cancel'));
    click(button(main(), 'Remove Person B'));
    click(main().querySelector('.button.danger'));
    await until(() => w.text().includes('Nobody has joined yet.'));
    expect(await w.rest.rpc(B.id, 'my_status', {})).toMatchObject({ member: false });
    click(button(main(), 'Leave the pair'));
    await until(() => w.text().includes('The pair ends for both of you'));
    click(main().querySelector('.button.danger'));
    await until(() => w.text().includes(T.startPair));
    expect(await w.rest.su(`select count(*)::int n from ${S}.groups`)).toEqual([{ n: 0 }]);
    expect((await w.marksOf(A.id)).length).toBe(1);
  });
});

describe('a pair that changed since the status was read', () => {
  it('reads the status again on a change of route: the starter sees the partner who accepted in another browser', async () => {
    await w.add(A, true);
    await w.add(B);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    w.app.start();
    await signedInAs(A, 'Invite the other person');
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(B.id, 'accept_invite', { p_me: B.id, p_code: inv.code });
    // the page has not been told; moving to Both liked reads the status again
    location.hash = '#/lists';
    await until(() => w.text().includes(T.nothingYet), 'Both liked with the partner');
    expect(w.text()).not.toContain(T.inviteFirst);
    location.hash = '#/pair';
    await until(() => w.text().includes('You and Person B.'));
  });
});

describe('R1.1-1: Both liked after the pair changed elsewhere', () => {
  it('never shows the last partner\'s ratings under the next partner\'s name', async () => {
    await w.add(A, true);
    await w.add(B);
    await w.add(C);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(B.id, 'accept_invite', { p_me: B.id, p_code: inv.code });
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 100001, true, 4), ($2, 'movie', 100001, true, 3)`, [A.id, B.id]);
    history.replaceState(null, '', '/#/lists');
    w.app.start();
    await w.signIn(A);
    await until(() => w.text().includes('Person B') && w.text().includes('Liked'), 'B on the list');
    location.hash = '#/pair';
    await until(() => w.text().includes('You and Person B.'));
    // elsewhere: B leaves, A makes a new invitation on another device, and C (who rated nothing) accepts
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv2 = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv2.code });
    window.dispatchEvent(new Event('focus'));
    await until(() => w.text().includes('You and Person C.'));
    location.hash = '#/lists';
    // not for one drawing: no stub of B's, and none under C's name, while the list is read again
    await until(() => w.text().includes(T.nothingYet), 'the new pair\'s list');
    expect(w.root.querySelector('.theirs')).toBeNull();
    expect(w.root.querySelectorAll('ul.stubs li.stub:not(.placeholder)')).toHaveLength(0);
  });

  it('drops the list drawn for the last partner at once when the status shows another', async () => {
    await w.add(A, true);
    await w.add(B);
    await w.add(C);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(B.id, 'accept_invite', { p_me: B.id, p_code: inv.code });
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 100001, true, 4), ($2, 'movie', 100001, true, 3), ($3, 'movie', 100001, true, 4)`, [A.id, B.id, C.id]);
    history.replaceState(null, '', '/#/lists');
    w.app.start();
    await w.signIn(A);
    await until(() => w.root.querySelector('.theirs .who')?.textContent === 'Person B' && w.root.querySelector('.theirs .what')?.textContent === 'Liked', 'B\'s Liked');
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv2 = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv2.code });
    // the list's read is held, so only the status answers: B's Liked must not be drawn beside C's name
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    w.rest.hold = (fn) => (fn === 'both_liked' ? held : undefined);
    window.dispatchEvent(new Event('focus'));
    await until(() => !w.text().includes('Person B'), 'the status read');
    expect(w.root.querySelector('.theirs .what')).toBeNull();
    release();
    await until(() => w.root.querySelector('.theirs .who')?.textContent === 'Person C', 'C on the list');
    expect(w.root.querySelector('.theirs .what')!.textContent).toBe('Loved');
  });
});

describe('R1.1-5: an invitation in a browser that keeps nothing', () => {
  it('keeps the code the page holds across the first sign-in answer and a sign-in; drops it at a sign-out or another person', async () => {
    w.app.stop();
    w = await makeWorld({ storage: null });
    await w.add(A, true);
    await w.add(B);
    await w.add(C);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    history.replaceState(null, '', `/#invite=${inv.code}`);
    w.app.start();
    await until(() => w.text().includes(T.haveInvitation), 'the invitation, signed out');
    expect(location.href).not.toContain(inv.code);
    await w.signIn(B);
    await until(() => w.text().includes('Person A invites you'));
    await w.signIn(C);
    await until(() => w.text().includes(T.privateHeading), 'C, with no invitation');
    expect(w.text()).not.toContain('Person A invites you');
  });

  it('drops the code at a sign-out', async () => {
    w.app.stop();
    w = await makeWorld({ storage: null });
    await w.add(A, true);
    await w.add(B);
    await w.rest.rpc(A.id, 'start_group', { p_me: A.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    history.replaceState(null, '', `/#invite=${inv.code}`);
    w.app.start();
    await w.signIn(B);
    await until(() => w.text().includes('Person A invites you'));
    await w.signOut();
    await until(() => w.text().includes('What have you both liked?'));
    expect(w.text()).not.toContain(T.haveInvitation);
  });
});

describe('AC-26: touch_person', () => {
  it('runs on a page load with a session and on the sign-in of a new person, not again for the same person', async () => {
    await w.add(A);
    await w.add(C);
    w.app.start();
    await until(() => w.text().includes('What have you both liked?'));
    const touches = () => w.rest.calls.filter((c) => c.url.endsWith('/rpc/touch_person')).map((c) => c.who);
    expect(touches()).toEqual([]);
    await signedInAs(A, T.privateHeading);
    await until(() => touches().length === 1);
    const statusCalls = () => w.rest.calls.filter((c) => c.url.endsWith('/rpc/my_status')).length;
    const before = statusCalls();
    await w.signIn(A); // the same person again (a tab shown again)
    let turns = 0;
    await until(() => ++turns > 200); // the page hears the event a turn later; give it many turns

    expect(touches()).toEqual([A.id]);
    expect(statusCalls()).toBe(before);
    w.newPage().start(); // a page load with a session
    await until(() => touches().length === 2);
    await w.signIn(C); // a new person
    await until(() => touches().length === 3);
    expect(touches()).toEqual([A.id, A.id, C.id]);
    expect(await w.rest.su(`select user_id from ${S}.people order by user_id`)).toEqual([{ user_id: A.id }, { user_id: C.id }]);
  });
});
