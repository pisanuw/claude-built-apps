// @vitest-environment jsdom
/**
 * Milestone 5 on the page under jsdom, over the real supabase-js client, migrations 0001 to 0005 and the function's
 * handler with made-up TMDB answers (test/page-world.ts); every title and person is invented. AC-62 ("Share my Loved
 * list" on the Pair page), AC-63 and AC-64 (the two Show lists), AC-65 (We disagree), AC-66 ("Want to see" and "Not
 * for me"), AC-67 (the filters and "Show more"), AC-68 (the empty states), AC-20's new screens, D-56's stale page
 * (D-116), and R4.3-1 (the run of own details: TMDB down against titles failing one by one).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { click, closeWorlds, makeWorld, until, type PersonInfo, type World } from './page-world';
import { gate } from './fake-tmdb';
import { lovedText, showMeEmpty, showMeLead, showOff, showThemEmpty, showThemLead, T } from '../src/core/words';
import { S, uid } from './db';

const A: PersonInfo = { id: uid(1), email: 'person.a@example.com', name: 'Person A' };
const B: PersonInfo = { id: uid(2), email: 'person.b@example.com', name: 'Person B' };
const C: PersonInfo = { id: uid(3), email: 'person.c@example.com', name: 'Person C' };
let w: World;

beforeEach(async () => {
  window.localStorage.clear();
  history.replaceState(null, '', '/#/show');
  w = await makeWorld();
  await w.rest.pair(A.id, B.id);
  w.people.push(A, B);
});
afterEach(closeWorlds);

const byKey = (k: string) => w.root.querySelector<HTMLElement>(`[data-key="${k}"]`);
const turns = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
const check = (k: string, on: boolean) => {
  const el = byKey(k) as HTMLInputElement;
  el.checked = on;
  el.dispatchEvent(new Event('change'));
};
async function open(p: PersonInfo, hash = '#/show') {
  history.replaceState(null, '', `/${hash}`);
  w.app.start();
  await w.signIn(p);
}
const rowsOf = (k: string) => [...(byKey(k)?.querySelectorAll<HTMLElement>(':scope > li') ?? [])].map((li) => li.dataset.row);
const rpcCalls = (fn: string) => w.rest.calls.filter((c) => c.url.endsWith(`/rpc/${fn}`));
const intentOf = async (who: string, id: number) => (await w.rest.su<{ intent: string | null }>(`select intent from ${S}.marks where user_id = $1 and media = 'movie' and tmdb_id = $2`, [who, id]))[0]?.intent;

/** Films 1 to n stored with a name (genre 18, no year), B Loved `bLoved`, A Loved `aLoved` (at fixed times). */
async function films(n: number, bLoved: number[], aLoved: number[] = []) {
  await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, details_at)
    select 'movie', g, 'Shown Invented ' || g, 'Shown Invented ' || g, null, array[18], 1000 - g, now(), '{}', '{}', '{}', now() from generate_series(1, $1::integer) g`, [n]);
  for (const id of bLoved) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', $2, true, 4)`, [B.id, id]);
  for (const id of aLoved)
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, updated_at) values ($1, 'movie', $2, true, 4, '2027-01-01T00:00:00Z'::timestamptz + $2::integer * interval '1 minute')`, [A.id, id]);
}
const lovedOn = async (...who: PersonInfo[]) => {
  for (const p of who) await w.rest.rpc(p.id, 'set_sharing', { p_me: p.id, p_titles: null, p_loved: true });
};
const showReady = () => until(() => !!byKey('show-me') || !!byKey('show-me-empty') || !!byKey('show-off'), 'Show each other drawn');

describe('AC-62: "Share my Loved list" on the Pair page', () => {
  it('is off until switched on, says what it shares, is separate from "Put each other\'s titles first", and works only when both have', async () => {
    await open(A, '#/pair');
    await until(() => !!byKey('share-loved'));
    expect((byKey('share-loved') as HTMLInputElement).checked).toBe(false);
    expect(w.text()).toContain(T.shareLoved);
    expect(w.text()).toContain(lovedText('Person B'));
    expect(lovedText('Person B')).toBe('Person B will see titles you rated Loved that they have not seen, and you will see which of your Loved titles they have not seen.');
    const line = () => byKey('loved-state')?.textContent;
    expect(line()).toBe('Off. It works only when you and Person B both switch it on.');
    check('share-loved', true);
    await until(() => line() === 'On for you. It starts when Person B switches it on too.');
    // separate: the titles switch is untouched, in the page and in the database
    expect((byKey('share-titles') as HTMLInputElement).checked).toBe(false);
    expect(await w.rest.su(`select share_titles, share_loved from ${S}.members where user_id = $1`, [A.id])).toEqual([{ share_titles: false, share_loved: true }]);
    // the call carried the key of the partner the page names (D-116)
    const sent = rpcCalls('set_sharing').at(-1)!.body as { p_partner: string };
    expect(sent.p_partner).toBe((await w.rest.rpc<{ partner: { key: string } }>(A.id, 'my_status')).partner.key);
    await lovedOn(B);
    window.dispatchEvent(new Event('focus'));
    await until(() => line() === 'On for both of you.');
    check('share-loved', false);
    await until(() => line() === 'Off. It works only when you and Person B both switch it on.');
    expect(await w.rest.su(`select share_loved from ${S}.members where user_id = $1`, [A.id])).toEqual([{ share_loved: false }]);
  });

  it('D-56, D-116: a page left open from before a partner change cannot switch sharing on for the new partner', async () => {
    await open(A, '#/pair');
    await until(() => w.text().includes('You and Person B.'));
    // behind this page, with no focus event: B leaves, C joins from an invitation A made elsewhere
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
    expect(w.text()).toContain(lovedText('Person B'));
    check('share-loved', true);
    await until(() => w.text().includes(T.partnerChanged), 'the page says the pair changed');
    expect(await w.rest.su(`select share_titles, share_loved from ${S}.members where user_id = $1`, [A.id])).toEqual([{ share_titles: false, share_loved: false }]);
    // the status is read again: the page names C, and the switch, shown off, now works for C
    await until(() => w.text().includes(lovedText('Person C')), 'the new partner named');
    expect((byKey('share-loved') as HTMLInputElement).checked).toBe(false);
    check('share-loved', true);
    await until(() => byKey('loved-state')?.textContent === 'On for you. It starts when Person C switches it on too.');
    expect(await w.rest.su(`select share_loved from ${S}.members where user_id = $1`, [A.id])).toEqual([{ share_loved: true }]);
  });
});

describe('AC-63, AC-64, AC-68: "Show me" and "Show <name>"', () => {
  it('with both switches on: Show me holds B\'s Loved films A has not seen, Show Person B holds A\'s Loved films B has not seen', async () => {
    await films(12, [1, 2, 3, 4], [7, 8, 9]);
    // A has seen 2; B has seen 8
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) values ($1, 'movie', 2, true), ($2, 'movie', 8, true)`, [A.id, B.id]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(w.root.querySelector('h2#show-me-h')!.textContent).toBe('Show me');
    expect(w.root.querySelector('h2#show-them-h')!.textContent).toBe('Show Person B');
    expect(w.text()).toContain(showMeLead('Person B'));
    expect(w.text()).toContain(showThemLead('Person B'));
    expect(rowsOf('show-me')).toEqual(['movie:1', 'movie:3', 'movie:4']);
    expect(rowsOf('show-them')).toEqual(['movie:9', 'movie:7']);
    // nothing of a count of the other's activity, and no rating word of theirs
    expect(w.text()).not.toMatch(/Loved \d|\d+ titles|Liked|Didn't like/);
  });

  it('with either switch off: says so, and lists nothing', async () => {
    await films(3, [1], [2]);
    await lovedOn(A);
    await open(A);
    await showReady();
    expect(byKey('show-off')!.textContent).toBe(showOff('Person B', true));
    expect(byKey('show-me')).toBeNull();
    expect(byKey('show-them')).toBeNull();
    expect(showOff('Person B', false)).toBe('"Share my Loved list" is off. These lists work when you and Person B have both switched it on, on the Pair page.');
  });

  it('AC-68: each list\'s empty state says what would fill it, with no number', async () => {
    await films(2, []);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(byKey('show-me-empty')!.textContent).toBe(showMeEmpty('Person B'));
    expect(byKey('show-them-empty')!.textContent).toBe(showThemEmpty('Person B'));
    location.hash = '#/disagree';
    await until(() => !!byKey('disagree-empty'), 'We disagree drawn');
    expect(byKey('disagree-empty')!.textContent).toBe(T.disagreeEmpty);
    for (const text of [showMeEmpty('Person B'), showThemEmpty('Person B'), T.disagreeEmpty]) expect(text).not.toMatch(/\d/);
  });

  it('AC-67: films, series or both, and "Show more" asks the next 60 of both lists with one offset', async () => {
    await films(70, Array.from({ length: 61 }, (_, i) => i + 1), [62, 63]);
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, vote_count, fetched_at) values ('tv', 5, 'Shown Series 5', 'Shown Series 5', array[18], 5, now())`);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'tv', 5, true, 4)`, [B.id]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(rowsOf('show-me')).toHaveLength(60);
    click(byKey('show-more'));
    await until(() => rowsOf('show-me').length === 62, 'the second page');
    expect((rpcCalls('show_lists').at(-1)!.body as { p_offset: number }).p_offset).toBe(60);
    expect(rowsOf('show-them')).toEqual(['movie:63', 'movie:62']);
    expect(byKey('show-more')).toBeNull();
    click(byKey('sfilter-Series'));
    await until(() => rowsOf('show-me').length === 1, 'series only');
    expect(rowsOf('show-me')).toEqual(['tv:5']);
    expect((rpcCalls('show_lists').at(-1)!.body as { p_media: string }).p_media).toBe('tv');
    expect(byKey('show-them-empty')).not.toBeNull();
  });
});

describe('R5.1-2: "Show more" after titles left Show me on screen', () => {
  it('"Not for me" and "Seen it" on drawn titles: the next page starts where the server\'s list now is, nothing skipped, nothing twice', async () => {
    // B Loved films 1 to 62 (Show me: 60, then 2); A Loved films 63 to 125 (Show Person B: 60, then 3)
    await films(125, Array.from({ length: 62 }, (_, i) => i + 1), Array.from({ length: 63 }, (_, i) => i + 63));
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(rowsOf('show-me')).toHaveLength(60);
    expect(rowsOf('show-them')).toHaveLength(60);
    click(byKey('not-movie:5'));
    await until(async () => (await intentOf(A.id, 5)) === 'not_for_me', '"Not for me" saved');
    click(byKey('seen-movie:6'));
    await until(() => !!byKey('rate-it-movie:6'), '"Seen it" saved');
    click(byKey('show-more'));
    await until(() => rowsOf('show-me').length === 62, 'the second page');
    // two drawn titles left the server's list, so Show me's next row is its 58th; Show Person B's 60 drawn rows
    // are not asked again from the 58th twice
    expect((rpcCalls('show_lists').at(-1)!.body as { p_offset: number }).p_offset).toBe(58);
    const me = rowsOf('show-me');
    expect(new Set(me).size).toBe(62);
    expect(me).toEqual(expect.arrayContaining(['movie:61', 'movie:62']));
    const them = rowsOf('show-them');
    expect(them).toHaveLength(63);
    expect(new Set(them).size).toBe(63);
    expect(byKey('show-more')).toBeNull();
  });

  it('the nearest right case: with nothing pressed, "Show more" asks from the 60th', async () => {
    await films(125, Array.from({ length: 62 }, (_, i) => i + 1), Array.from({ length: 63 }, (_, i) => i + 63));
    await lovedOn(A, B);
    await open(A);
    await showReady();
    click(byKey('want-movie:5'));
    await until(async () => (await intentOf(A.id, 5)) === 'want', '"Want to see" saved (it stays in the list)');
    click(byKey('show-more'));
    await until(() => rowsOf('show-me').length === 62, 'the second page');
    expect((rpcCalls('show_lists').at(-1)!.body as { p_offset: number }).p_offset).toBe(60);
    expect(rowsOf('show-them')).toHaveLength(63);
  });
});

describe('R5.1-3: the new screens\' guards', () => {
  it('"Show more" on Show each other computed with another partner starts the lists again under the new name (m11)', async () => {
    await films(70, Array.from({ length: 61 }, (_, i) => i + 1));
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(rowsOf('show-me')).toHaveLength(60);
    // behind the page, B leaves and C joins, Loves film 65, and both switch "Share my Loved list" on again
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 65, true, 4)`, [C.id]);
    await lovedOn(A, C);
    // the "Show more" page passes; the read after the status names C is held, so whatever the page drew from the
    // mixed page would stay on screen
    const before = rpcCalls('show_lists').length;
    const held = gate();
    let answers = 0;
    w.rest.holdAnswer = (fn) => (fn === 'show_lists' && ++answers >= 2 ? held.wait : undefined);
    click(byKey('show-more'));
    await until(() => rpcCalls('show_lists').length >= before + 2, 'the status read, then the lists read again');
    await turns(20);
    expect(rowsOf('show-me')).not.toContain('movie:65');
    expect(w.text()).not.toContain('Show Person C');
    held.open();
    w.rest.holdAnswer = undefined;
    await until(() => rowsOf('show-me').join() === 'movie:65', 'C\'s list alone');
    expect(w.root.querySelector('h2#show-them-h')!.textContent).toBe('Show Person C');
    await turns(20);
    expect(rowsOf('show-me')).toEqual(['movie:65']);
  });

  it('switching "Share my Loved list" off drops the open lists: with the next read held, nothing of them is drawn (m12)', async () => {
    await films(4, [1]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(rowsOf('show-me')).toEqual(['movie:1']);
    location.hash = '#/pair';
    await until(() => !!byKey('share-loved') && (byKey('share-loved') as HTMLInputElement).checked, 'the switch, on');
    check('share-loved', false);
    await until(async () => (await w.rest.su<{ share_loved: boolean }>(`select share_loved from ${S}.members where user_id = $1`, [A.id]))[0].share_loved === false, 'switched off');
    await until(() => !(byKey('share-loved') as HTMLInputElement).checked && byKey('share-loved')!.getAttribute('aria-disabled') !== 'true');
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn) => {
      if (fn !== 'show_lists' || holding) return;
      holding = true;
      return held.wait;
    };
    location.hash = '#/show';
    await until(() => holding, 'the read held');
    await turns(20);
    expect(byKey('show-me')).toBeNull();
    expect(w.text()).not.toContain('Shown Invented 1');
    held.open();
    w.rest.holdAnswer = undefined;
    await until(() => !!byKey('show-off'), 'says the lists are off');
    expect(byKey('show-me')).toBeNull();
  });

  it('a press of A\'s still being saved does not show on B\'s card for the same title after a change of person (m13)', async () => {
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
      select 'movie', 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990 + g % 10, case when g <= 12 then array[18] else array[99] end,
             case when g <= 12 then g else 1000 + g end, now(), '{}', '{}', '{}'::integer[], 100, now() from generate_series(1, 20) g`);
    for (const p of [A, B]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, 20) g`, [p.id]);
    await open(A, '#/new');
    await until(() => !!byKey('new-heading'), 'A\'s New for both');
    const first = w.root.querySelector<HTMLElement>('ul.suggestions > li')!.dataset.row!;
    const saving = gate();
    w.rest.hold = (fn, who) => (fn === 'set_intent' && who === A.id ? saving.wait : undefined);
    click(byKey(`want-${first}`));
    await until(() => rpcCalls('set_intent').length === 1 && byKey(`want-${first}`)!.getAttribute('aria-disabled') === 'true', 'A\'s press being saved');
    await w.signOut();
    await w.signIn(B);
    await until(() => w.app.person?.id === B.id && !!byKey('new-heading') && !!byKey(`want-${first}`), 'B\'s New for both, with the same title');
    expect(byKey(`want-${first}`)!.getAttribute('aria-disabled')).toBeNull();
    expect(byKey(`want-${first}`)!.getAttribute('aria-pressed')).toBe('false');
    click(byKey(`want-${first}`));
    await until(async () => (await intentOf(B.id, Number(first.split(':')[1]))) === 'want', 'B\'s own press saved');
    saving.open();
    w.rest.hold = undefined;
  });
});

describe('AC-66: "Want to see" and "Not for me"', () => {
  it('on Show me: "Want to see" shows a badge and is taken back; "Not for me" is marked, taken back, and leaves the list at the next read', async () => {
    await films(5, [1, 2, 3]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    const want = () => byKey('want-movie:1') as HTMLButtonElement;
    click(want());
    await until(async () => (await intentOf(A.id, 1)) === 'want', 'want saved');
    await until(() => want().getAttribute('aria-pressed') === 'true');
    expect(w.root.querySelector('[data-row="movie:1"] .want-badge')!.textContent).toBe(T.wantToSee);
    click(want());
    await until(async () => (await intentOf(A.id, 1)) === null, 'taken back');
    await until(() => !w.root.querySelector('[data-row="movie:1"] .want-badge'));
    const not = () => byKey('not-movie:2') as HTMLButtonElement;
    click(not());
    await until(async () => (await intentOf(A.id, 2)) === 'not_for_me', 'not for me saved');
    await until(() => not().getAttribute('aria-pressed') === 'true');
    expect(w.root.querySelector('[data-row="movie:2"]')!.textContent).toContain(T.notForMeNote);
    click(not());
    await until(async () => (await intentOf(A.id, 2)) === null, 'taken back');
    click(byKey('not-movie:3'));
    await until(async () => (await intentOf(A.id, 3)) === 'not_for_me', 'not for me saved');
    // the next read leaves it out
    location.hash = '#/lists';
    await turns(20);
    location.hash = '#/show';
    await until(() => rowsOf('show-me').length === 2 && !rowsOf('show-me').includes('movie:3'), 'read again without 3');
    expect(rowsOf('show-me')).toEqual(['movie:1', 'movie:2']);
  });

  it('while a press is being saved its buttons show the value being saved, and another press sends nothing', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    const held = gate();
    w.rest.hold = (fn) => (fn === 'set_intent' ? held.wait : undefined);
    click(byKey('want-movie:1'));
    await until(() => rpcCalls('set_intent').length === 1);
    await turns(5);
    expect(byKey('want-movie:1')!.getAttribute('aria-pressed')).toBe('true');
    expect(byKey('want-movie:1')!.getAttribute('aria-disabled')).toBe('true');
    click(byKey('not-movie:1'));
    click(byKey('want-movie:1'));
    await turns(10);
    expect(rpcCalls('set_intent')).toHaveLength(1);
    held.open();
    w.rest.hold = undefined;
    await until(() => byKey('want-movie:1')!.getAttribute('aria-disabled') === null);
    expect(await intentOf(A.id, 1)).toBe('want');
    expect(byKey('want-movie:1')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('a refused save says "Not saved" and the buttons show what the database holds', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    w.rest.down = true;
    click(byKey('want-movie:1'));
    await until(() => w.text().includes(T.notSaved));
    w.rest.down = false;
    expect(byKey('want-movie:1')!.getAttribute('aria-pressed')).toBe('false');
    expect(await intentOf(A.id, 1)).toBeUndefined();
  });

  it('on "Show <name>", A\'s own Loved titles: no buttons; B\'s "Not for me" on A\'s Loved film takes it out of A\'s Show Person B', async () => {
    await films(3, [], [1, 2]);
    await lovedOn(A, B);
    await w.rest.rpc(B.id, 'set_intent', { p_me: B.id, p_media: 'movie', p_id: 1, p_intent: 'not_for_me', p_title: null });
    await open(A);
    await showReady();
    expect(rowsOf('show-them')).toEqual(['movie:2']);
    expect(byKey('want-movie:2')).toBeNull();
  });
});

describe('AC-65, AC-67: "We disagree"', () => {
  it('lists titles both rated two or more steps apart as torn stubs with both ratings, filtered by kind', async () => {
    await films(4, []);
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, vote_count, fetched_at) values ('tv', 9, 'Disputed Series 9', 'Disputed Series 9', array[18], 5, now())`);
    const both = [['movie', 1, 4, 1], ['movie', 2, 3, 2], ['movie', 3, 1, 3], ['tv', 9, 4, 2]] as const;
    for (const [m, id, a, b] of both) {
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, $2, $3, true, $4)`, [A.id, m, id, a]);
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, $2, $3, true, $4)`, [B.id, m, id, b]);
    }
    await open(A, '#/disagree');
    await until(() => !!byKey('disagree-list'), 'We disagree drawn');
    const stubs = () => [...byKey('disagree-list')!.querySelectorAll('li.stub')].map((li) => [li.querySelector('.stub-name')!.textContent, li.querySelector('.mine .what')!.textContent, li.querySelector('.theirs .who')!.textContent, li.querySelector('.theirs .what')!.textContent]);
    expect(stubs()).toEqual([
      ['Shown Invented 1', 'Loved', 'Person B', "Didn't like"],
      ['Disputed Series 9', 'Loved', 'Person B', 'It was OK'],
      ['Shown Invented 3', "Didn't like", 'Person B', 'Liked'],
    ]);
    click(byKey('dfilter-Films'));
    await until(() => !!byKey('disagree-list') && stubs().length === 2, 'films only');
    expect((rpcCalls('disagreements').at(-1)!.body as { p_media: string }).p_media).toBe('movie');
  });
});

describe('AC-20: the new screens after a change of person', () => {
  it('keeps nothing of A\'s after A signs out and B signs in, and drops A\'s answer in flight', async () => {
    await films(4, [1], [2, 3]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    expect(rowsOf('show-me')).toEqual(['movie:1']);
    // a "Want to see" of A's in flight, and A's read of the lists held
    const saving = gate();
    w.rest.hold = (fn, who) => (fn === 'set_intent' && who === A.id ? saving.wait : undefined);
    click(byKey('want-movie:1'));
    await until(() => rpcCalls('set_intent').length === 1, 'A\'s press sent');
    const held = gate();
    let holding = false;
    w.rest.holdAnswer = (fn, who) => {
      if (fn !== 'show_lists' || who !== A.id || holding) return;
      holding = true;
      return held.wait;
    };
    click(byKey('sfilter-Films'));
    await until(() => holding, 'A\'s read held');
    await w.signOut();
    await w.signIn(B);
    await until(() => w.app.person?.id === B.id && (!!byKey('show-me') || !!byKey('show-me-empty')), 'B\'s screen');
    held.open();
    saving.open();
    w.rest.holdAnswer = undefined;
    w.rest.hold = undefined;
    await turns(40);
    // B's own lists: Show me holds A's Loved films B has not seen; Show Person A holds B's Loved film 1
    expect(rowsOf('show-me')).toEqual(['movie:2', 'movie:3']);
    expect(rowsOf('show-them')).toEqual(['movie:1']);
    expect(w.root.querySelector('h2#show-them-h')!.textContent).toBe('Show Person A');
    expect(byKey('sfilter-Both')!.getAttribute('aria-pressed')).toBe('true');
    // nothing of A's press: no badge, no pressed button, no message
    expect(w.root.querySelector('.want-badge')).toBeNull();
    expect(w.root.querySelectorAll('[aria-pressed="true"][data-key^="want-"], [aria-disabled="true"][data-key^="want-"]')).toHaveLength(0);
    expect(w.text()).not.toContain(T.notSaved);
  });
});

describe('R1.2-1 for the new lists: drawn only under the partner they were computed with', () => {
  it('B leaves and C joins behind the page: the lists are not drawn under B\'s name, the status is read again, then C\'s lists are drawn', async () => {
    await films(4, [1]);
    await lovedOn(A, B);
    await open(A, '#/pair');
    await until(() => w.text().includes('You and Person B.'));
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 4, true, 4)`, [C.id]);
    await w.rest.su(`update ${S}.members set share_loved = true`);
    const heads: string[] = [];
    const seen = new MutationObserver(() => {
      const h2 = w.root.querySelector('h2#show-them-h');
      if (h2) heads.push(h2.textContent!);
    });
    seen.observe(w.root, { childList: true, subtree: true });
    location.hash = '#/show';
    await until(() => rowsOf('show-me').join() === 'movie:4', 'C\'s Show me');
    seen.disconnect();
    expect(new Set(heads)).toEqual(new Set(['Show Person C']));
  });
});

describe('R1.2-1, R1.3-1 for the new lists: while the list and the status name different partners', () => {
  it('nothing is drawn, the status is read again, and the lists are drawn once both name the new partner', async () => {
    await films(4, [1]);
    await lovedOn(A, B);
    await open(A, '#/pair');
    await until(() => w.text().includes('You and Person B.'));
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
    await w.rest.su(`update ${S}.members set share_loved = true`);
    // the status answers wait, so the page still names B when C's lists arrive
    const held = gate();
    w.rest.holdAnswer = (fn) => (fn === 'my_status' ? held.wait : undefined);
    const before = rpcCalls('my_status').length;
    location.hash = '#/show';
    await until(() => rpcCalls('show_lists').length >= 1, 'the lists asked');
    await until(() => rpcCalls('my_status').length - before >= 2, 'the status read again for the list');
    await turns(40);
    expect(w.root.querySelector('h2#show-them-h')).toBeNull();
    expect(w.root.querySelector('.stubs .stub.placeholder')).not.toBeNull();
    held.open();
    w.rest.holdAnswer = undefined;
    await until(() => w.root.querySelector('h2#show-them-h')?.textContent === 'Show Person C', 'C\'s lists');
  });
});

describe('R4.3-1: the run of the person\'s own details tells TMDB down from titles failing one by one', () => {
  /** Both rated 20 films with details (so New for both is ready), and A has `bare` more rated films without details. */
  async function ready() {
    w.tmdb.total = 400;
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
      select 'movie', 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990, case when g <= 12 then array[18] else array[99] end, g, now(), '{}', '{}', '{}', 100, now() from generate_series(1, 20) g`);
    for (const p of [A, B]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, 20) g`, [p.id]);
  }
  const bare = async () => Number((await w.rest.su<{ n: number }>(`select count(*)::int as n from ${S}.marks m left join ${S}.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
    where m.user_id = $1 and m.rating is not null and t.details_at is null`, [A.id]))[0].n);
  const ownDetailCalls = () => w.apiCalls.filter((c) => c.path.startsWith('/api/details') && /ids=1(00[0-2]\d\d)/.test(c.path));
  const healthCalls = () => w.apiCalls.filter((c) => c.path === '/api/health');
  const done = () => until(() => !!byKey('new-heading') || !!byKey('new-need'), 'New for both drawn');

  for (const mode of ['down', 'error'] as const) {
    it(`TMDB ${mode === 'down' ? 'unreachable' : 'answering 500'} for every request, with 200 bare titles: 4 /api/details calls, one health check, then it stops (the reviewer's P2)`, async () => {
      await ready();
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 100000 + g, true, 4 from generate_series(1, 200) g`, [A.id]);
      w.tmdb.mode = mode;
      await open(A, '#/new');
      await done();
      expect(ownDetailCalls()).toHaveLength(4);
      expect(healthCalls()).toHaveLength(1);
      // the health check carries no sign-in token
      expect(healthCalls()[0].who).toBeNull();
      expect(await bare()).toBe(200);
      expect(w.text()).toContain(T.someUnchecked);
    });
  }

  it('100 titles failing one by one at the head, 45 older that TMDB answers: the older ones are completed (the reviewer\'s P3)', async () => {
    await ready();
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, updated_at) select $1, 'movie', 100000 + g, true, 4, now() - interval '1 day' from generate_series(1, 45) g`, [A.id]);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating, updated_at) select $1, 'movie', 100200 + g, true, 1, now() - g * interval '1 second' from generate_series(1, 100) g`, [A.id]);
    w.tmdb.hold = (u) => (/^\/3\/movie\/100(2\d\d|300)$/.test(u.pathname) && u.pathname !== '/3/movie/100200' ? Promise.reject(new TypeError('fetch failed')) : undefined);
    await open(A, '#/new');
    await done();
    const older = await w.rest.su<{ n: number }>(`select count(*)::int as n from ${S}.marks m join ${S}.titles t on t.media = m.media and t.tmdb_id = m.tmdb_id
      where m.user_id = $1 and m.tmdb_id between 100001 and 100045 and t.details_at is not null`, [A.id]);
    expect(older[0].n).toBe(45);
    expect(await bare()).toBe(100);
    expect(w.text()).toContain(T.someUnchecked);
    expect(healthCalls()).toHaveLength(1);
    // each failing title asked once
    const failing = ownDetailCalls().flatMap((c) => new URL(c.path, 'https://x.example').searchParams.get('ids')!.split(',').map(Number)).filter((id) => id > 100200);
    expect(failing).toHaveLength(100);
    expect(new Set(failing).size).toBe(100);
  });

  it('a round whose calls TMDB answered is not idle: with every save refused, no health read, and each title asked once', async () => {
    await ready();
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 100000 + g, true, 4 from generate_series(1, 45) g`, [A.id]);
    w.rest.hold = (fn) => (fn === 'save_titles' ? Promise.reject(new Error('refused')) : undefined);
    await open(A, '#/new');
    await done();
    w.rest.hold = undefined;
    expect(healthCalls()).toHaveLength(0);
    const asked = ownDetailCalls().flatMap((c) => new URL(c.path, 'https://x.example').searchParams.get('ids')!.split(',').map(Number));
    expect(asked).toHaveLength(45);
    expect(new Set(asked).size).toBe(45);
    expect(w.text()).toContain(T.someUnchecked);
  });

  it('the nearest right case: titles that answer need no health check', async () => {
    await ready();
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 100000 + g, true, 4 from generate_series(1, 90) g`, [A.id]);
    await open(A, '#/new');
    await done();
    expect(await bare()).toBe(0);
    expect(healthCalls()).toHaveLength(0);
    expect(w.text()).not.toContain(T.someUnchecked);
  });
});

describe('AC-66 on "New for both"', () => {
  it('"Not for me" on a suggestion is saved, marked, and the title is left out at the next opening; "Want to see" shows its badge', async () => {
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
      select 'movie', 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990 + g % 10, case when g <= 12 then array[18] else array[99] end,
             case when g <= 12 then g else 1000 + g end, now(), '{}', '{}', '{}'::integer[], 100, now() from generate_series(1, 20) g`);
    for (const p of [A, B]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, 20) g`, [p.id]);
    await open(A, '#/new');
    await until(() => !!byKey('new-heading'), 'New for both drawn');
    const rows = () => [...w.root.querySelectorAll<HTMLElement>('ul.suggestions > li')].map((li) => li.dataset.row!);
    const [first, second] = rows();
    click(byKey(`not-${first}`));
    await until(async () => (await intentOf(A.id, Number(first.split(':')[1]))) === 'not_for_me', 'saved');
    await until(() => byKey(`not-${first}`)!.getAttribute('aria-pressed') === 'true');
    expect(w.root.querySelector(`[data-row="${first}"]`)!.textContent).toContain(T.notForMeNote);
    click(byKey(`want-${second}`));
    await until(async () => (await intentOf(A.id, Number(second.split(':')[1]))) === 'want', 'want saved');
    await until(() => byKey(`want-${second}`)!.getAttribute('aria-disabled') === null);
    expect(w.root.querySelector(`[data-row="${second}"] .want-badge`)).not.toBeNull();
    location.hash = '#/lists';
    await turns(20);
    location.hash = '#/new';
    await until(() => !!byKey('new-heading') && !rows().includes(first), 'read again without the title');
    expect(rows()[0]).toBe(second);
    expect(w.root.querySelector(`[data-row="${second}"] .want-badge`)!.textContent).toBe(T.wantToSee);
    // B's list: the title A marked "Not for me" is left out for B too, and A's "Want to see" shows no badge to B
    const bList = await w.rest.rpc<{ items: { id: number; want: boolean }[] }>(B.id, 'new_for_both', { p_media: 'movie' });
    expect(bList.items.map((x) => `movie:${x.id}`)).not.toContain(first);
    expect(bList.items.find((x) => `movie:${x.id}` === second)!.want).toBe(false);
  });
});

describe('screen 13\'s error and "not paired" states for the new lists (AC-77\'s kind, tested now)', () => {
  it('the partner left behind the page: Show each other says so after no_partner, and reads the status once', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    await open(A, '#/pair');
    await until(() => w.text().includes('You and Person B.'));
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const before = rpcCalls('my_status').length;
    // straight to the route, with no hash event that reads the status first
    history.replaceState(null, '', '/#/show');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await until(() => w.text().includes(T.inviteFirst), 'alone');
    await turns(40);
    expect(rpcCalls('show_lists')).toHaveLength(1);
    expect(rpcCalls('my_status').length - before).toBeLessThanOrEqual(2);
  });

  it('a read that fails says so with "Try again", which reads the status and then the list', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    w.rest.hold = (fn) => (fn === 'show_lists' ? Promise.reject(new Error('lost')) : undefined);
    await open(A);
    await until(() => !!byKey('retry-show'), 'the error');
    expect(w.text()).toContain(T.listError);
    w.rest.hold = undefined;
    click(byKey('retry-show'));
    await until(() => rowsOf('show-me').join() === 'movie:1', 'read again');
  });

  it('We disagree: a failed read, then "Try again"; "Show more" computed with another partner starts the list again', async () => {
    await films(70, []);
    for (let i = 1; i <= 61; i++) {
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', $2, true, 4)`, [A.id, i]);
      await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', $2, true, 1)`, [B.id, i]);
    }
    w.rest.hold = (fn) => (fn === 'disagreements' ? Promise.reject(new Error('lost')) : undefined);
    await open(A, '#/disagree');
    await until(() => !!byKey('retry-disagree'), 'the error');
    w.rest.hold = undefined;
    click(byKey('retry-disagree'));
    await until(() => (byKey('disagree-list')?.children.length ?? 0) === 60, 'read again');
    // behind the page, B leaves and C joins and rates: the second page is C's, so the list starts again under C's name
    await w.add(C);
    await w.rest.rpc(B.id, 'leave_group', { p_me: B.id });
    const inv = await w.rest.rpc<{ code: string }>(A.id, 'create_invite', { p_me: A.id });
    await w.rest.rpc(C.id, 'accept_invite', { p_me: C.id, p_code: inv.code });
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'movie', 5, true, 1)`, [C.id]);
    click(byKey('disagree-more'));
    await until(() => (byKey('disagree-list')?.children.length ?? 0) === 1, 'C\'s list');
    expect(byKey('disagree-list')!.querySelector('.theirs .who')!.textContent).toBe('Person C');
  });

  it('a press refused with too_many says so; a press after another person signed in elsewhere says the sign-in changed', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen) select $1, 'tv', g, true from generate_series(1, 10000) g`, [A.id]);
    await open(A);
    await showReady();
    click(byKey('want-movie:1'));
    await until(() => w.text().includes(T.tooMany), 'too_many said');
    expect(byKey('want-movie:1')!.getAttribute('aria-pressed')).toBe('false');
    await w.add(C);
    w.storeSession(C);
    click(byKey('want-movie:1'));
    await until(() => w.text().includes(T.sessionChanged) || w.app.person?.id === C.id, 'refused');
    expect(await intentOf(A.id, 1)).toBeUndefined();
    expect(await intentOf(C.id, 1)).toBeUndefined();
  });
});

describe('CR-44: "Seen it" on a suggested or shown title', () => {
  it('on Show me, after "Want to see": the title is marked seen (its "Want to see" kept), waits on Rate, is rated there, and leaves Show me and the other\'s Show <name>', async () => {
    await films(3, [1, 2]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    click(byKey('want-movie:1'));
    await until(async () => (await intentOf(A.id, 1)) === 'want', 'want saved');
    await until(() => byKey('seen-movie:1')?.getAttribute('aria-disabled') === null);
    click(byKey('seen-movie:1'));
    await until(() => !!byKey('seen-note-movie:1'), 'the note');
    expect(byKey('seen-note-movie:1')!.textContent).toContain(T.seenNote);
    const mark = async () => (await w.rest.su(`select seen, rating, intent, source from ${S}.marks where user_id = $1 and media = 'movie' and tmdb_id = 1`, [A.id]))[0];
    expect(await mark()).toEqual({ seen: true, rating: null, intent: 'want', source: 'tap' });
    // before A rates it, B's "Show Person A" already leaves it out: A has now seen it
    const bView = await w.rest.rpc<{ for_them: { id: number }[] }>(B.id, 'show_lists', { p_media: null, p_offset: 0, p_limit: 60 });
    expect(bView.for_them.map((x) => x.id)).toEqual([2]);
    // "Rate it" opens the card, where the title waits
    click(byKey('rate-it-movie:1'));
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Shown Invented 1', 'the card');
    click(w.root.querySelector('[data-key="rate-4"]'));
    await until(async () => (await mark()).rating === 4, 'rated');
    location.hash = '#/show';
    await until(() => rowsOf('show-me').join() === 'movie:2', 'read again without it');
  });

  it('"Rate it" opens the card of the title\'s kind, read again even when that queue was read empty before', async () => {
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, vote_count, fetched_at) values ('tv', 7, 'Shown Series 7', 'Shown Series 7', array[18], 5, now())`);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'tv', 7, true, 4)`, [B.id]);
    await lovedOn(A, B);
    // both queues read, and empty, while the page shows films
    await open(A, '#/card');
    await until(() => w.text().includes(T.nothingWaiting), 'films: nothing waiting');
    click(byKey('kind-tv'));
    await until(() => byKey('kind-tv')!.getAttribute('aria-pressed') === 'true' && w.text().includes(T.nothingWaiting), 'series: nothing waiting');
    click(byKey('kind-movie'));
    location.hash = '#/show';
    await until(() => rowsOf('show-me').join() === 'tv:7', 'the series in Show me');
    click(byKey('seen-tv:7'));
    await until(() => !!byKey('rate-it-tv:7'), 'Rate it');
    click(byKey('rate-it-tv:7'));
    await until(() => w.root.querySelector('.rating-card h2')?.textContent === 'Shown Series 7', 'the series waits on its card');
    expect(byKey('kind-tv')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('on New for both: marked seen, and left out at the next opening', async () => {
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, year, genre_ids, vote_count, fetched_at, maker_ids, cast_ids, rec_ids, runtime, details_at)
      select 'movie', 300000 + g, 'Rated Invented ' || g, 'Rated Invented ' || g, 1990 + g % 10, case when g <= 12 then array[18] else array[99] end,
             case when g <= 12 then g else 1000 + g end, now(), '{}', '{}', '{}'::integer[], 100, now() from generate_series(1, 20) g`);
    for (const p of [A, B]) await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) select $1, 'movie', 300000 + g, true, case when g <= 12 then 4 else 1 end from generate_series(1, 20) g`, [p.id]);
    await open(A, '#/new');
    await until(() => !!byKey('new-heading'), 'New for both drawn');
    const rows = () => [...w.root.querySelectorAll<HTMLElement>('ul.suggestions > li')].map((li) => li.dataset.row!);
    const first = rows()[0];
    click(byKey(`seen-${first}`));
    await until(() => !!byKey(`seen-note-${first}`), 'the note');
    const id = Number(first.split(':')[1]);
    expect((await w.rest.su(`select seen, intent from ${S}.marks where user_id = $1 and media = 'movie' and tmdb_id = $2`, [A.id, id]))[0]).toEqual({ seen: true, intent: null });
    expect(byKey(`want-${first}`)).toBeNull();
    location.hash = '#/lists';
    await turns(20);
    location.hash = '#/new';
    await until(() => !!byKey('new-heading') && !rows().includes(first), 'read again without it');
  });

  it('while "Seen it" is saved, no other press is sent; a refusal says "Not saved" and the buttons stay', async () => {
    await films(2, [1]);
    await lovedOn(A, B);
    await open(A);
    await showReady();
    const held = gate();
    w.rest.hold = (fn) => (fn === 'tap_marks' ? held.wait : undefined);
    click(byKey('seen-movie:1'));
    await until(() => rpcCalls('tap_marks').length === 1);
    await turns(5);
    expect(byKey('want-movie:1')!.getAttribute('aria-disabled')).toBe('true');
    click(byKey('want-movie:1'));
    click(byKey('seen-movie:1'));
    await turns(10);
    expect(rpcCalls('set_intent')).toHaveLength(0);
    expect(rpcCalls('tap_marks')).toHaveLength(1);
    held.open();
    w.rest.hold = undefined;
    await until(() => !!byKey('seen-note-movie:1'));
    // a refusal, on another title
    await w.rest.su(`insert into ${S}.titles (media, tmdb_id, name, original_name, genre_ids, vote_count, fetched_at) values ('tv', 7, 'Shown Series 7', 'Shown Series 7', array[18], 5, now())`);
    await w.rest.su(`insert into ${S}.marks (user_id, media, tmdb_id, seen, rating) values ($1, 'tv', 7, true, 4)`, [B.id]);
    location.hash = '#/lists';
    await turns(20);
    location.hash = '#/show';
    await until(() => rowsOf('show-me').join() === 'tv:7', 'the series');
    w.rest.down = true;
    click(byKey('seen-tv:7'));
    await until(() => w.text().includes(T.notSaved));
    w.rest.down = false;
    expect(byKey('seen-tv:7')).not.toBeNull();
    expect(byKey('seen-note-tv:7')).toBeNull();
  });
});
