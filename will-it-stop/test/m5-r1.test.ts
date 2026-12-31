// @vitest-environment jsdom
/**
 * Milestone 5's review round 1 (build/review-m5-r1.md, R5.1-1 to R5.1-9) and Manager's AC-42 failure
 * (acceptance/m5.md). Two "tabs" are two sessions over one store, each with its own root, as two tabs of one browser
 * share localStorage; a storage event is dispatched by the test where a browser would send one, and some cases have
 * none, so that the page's own checks are tested too. Each case has its nearest case beside it.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadBank } from '../src/core/bank';
import { dayDate, todaysFive } from '../src/core/day';
import { guestOfferWords, MSG } from '../src/core/messages';
import { judge as judgeHere } from '../src/core/referee';
import { supabaseCloud } from '../src/lib/cloud';
import type { Crowd } from '../src/lib/crowd';
import { browserStore, dayKeyOf, keepPast, pastKeyOf, readDay, readPast, writeDay, type Bet, type KV } from '../src/lib/day-store';
import { ASKED_KEY, dropOwner, markAsked, moveGuestToAccount } from '../src/lib/history';
import { moreKeyOf, readMore, writeMore } from '../src/lib/more-store';
import { queueKeyOf, readQueue, rowOfDaily } from '../src/lib/saves';
import { signInKeyOf, signInStored } from '../src/lib/supabase-env';
import type { Person, Track } from '../src/ui/app';
import type { Judge } from '../src/ui/judge';
import type { Schedule } from '../src/ui/run';
import { SIGNIN_WAIT_MS, startSession } from '../src/ui/session';
import { memDb } from './cloud-fake';

const html = readFileSync('index.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const inner = body.replace(/^\s*<div id="app">/, '').replace(/<\/div>\s*$/, '');
const bank = loadBank();
const NOW = Date.parse('2026-12-26T12:00:00Z');
const TODAY = todaysFive(bank, 1);
const ids = TODAY.map((p) => p.id);
const noClock: Schedule = () => () => undefined;
const A: Person = { id: '11111111-1111-4111-8111-111111111111', email: 'ann@example.com' };
const B: Person = { id: '22222222-2222-4222-8222-222222222222', email: 'bo@example.com' };
const memory = (): KV & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, get: (k) => map.get(k) ?? null, set: (k, v) => void map.set(k, v), remove: (k) => void map.delete(k) };
};
const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0));
};
const instantJudge: Judge = (p) => ({ result: Promise.resolve({ kind: 'verdict', verdict: judgeHere(p) }), cancel: () => undefined });
const go = (hash: string) => {
  history.replaceState(null, '', hash);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
};
/** A storage event as another tab's write or removal of `key` would send. */
const heard = (key: string, store: KV) => window.dispatchEvent(new StorageEvent('storage', { key, newValue: store.get(key) }));
const right = (k: number) => judgeHere(TODAY[k].program).kind === 'stops';

interface TabOpts {
  person?: Person | null;
  fetch?: typeof fetch;
  track?: Track;
  signInStored?: boolean;
  signInWait?: Schedule;
}

/** One tab: a session on `root` over `store`, with a fake sign-in the test tells of each change. */
function tab(root: HTMLElement, store: KV, db: ReturnType<typeof memDb>, o: TabOpts = {}) {
  const crowd: Crowd = { record: async () => ({ stops: 1, forever: 0 }), tally: async () => ({ stops: 1, forever: 0 }) };
  let notify: ((p: Person | null) => void) | null = null;
  let deleteFetch: typeof fetch | null = null;
  const downloads: string[] = [];
  const session = startSession({
    root,
    store,
    fetch: o.fetch,
    signInStored: o.signInStored,
    signInWait: o.signInWait,
    app: {
      now: () => NOW,
      clock: noClock,
      reducedMotion: () => true,
      schedule: () => () => undefined,
      crowd,
      recordWait: () => () => undefined,
      track: o.track ?? (() => undefined),
      judge: instantJudge,
      download: (_n, t) => void downloads.push(t),
    },
  });
  const attach = () =>
    session.attach({
      onAuth: (cb) => ((notify = cb), cb(o.person ?? null), () => (notify = null)),
      mountSignIn: (_h, f) => ((deleteFetch = f), () => undefined),
      cloudFor: (p) => supabaseCloud(db.client, p.id),
    });
  if (o.signInStored === undefined) attach();
  const btn = (name: string) => [...root.querySelectorAll('button')].find((b) => b.textContent === name);
  const press = (name: string) => {
    const b = btn(name);
    if (!b) throw new Error(`no "${name}" in ${root.querySelector('main')?.textContent}`);
    b.click();
  };
  const text = (sel: string) => root.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
  return {
    session,
    attach,
    press,
    btn,
    text,
    root,
    downloads,
    notify: (p: Person | null) => notify?.(p),
    deleteFetch: () => deleteFetch!,
    /** Bets today's program on "It stops", skips the bonus, and goes on. */
    bet(next = true) {
      press('It stops');
      press(MSG.justRun);
      if (next && btn('Next program')) press('Next program');
    },
  };
}

function oneRoot() {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = body;
  return document.getElementById('app')!;
}
function twoRoots() {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = body + `<div id="app2">${inner}</div>`;
  return [document.getElementById('app')!, document.getElementById('app2')!] as const;
}
/** "Delete my history" on My record in tab `t` (the route is the window's, so both tabs go there). */
async function deleteHistory(t: ReturnType<typeof tab>) {
  go('#/stats');
  await settle();
  t.press(MSG.deleteHistory);
  (t.root.querySelector('.delete-confirm') as HTMLButtonElement).click();
  await settle();
}
const answer = (status: string) => async () => new Response(JSON.stringify({ status }), { headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  history.replaceState(null, '', '#/');
  document.body.innerHTML = '';
});

describe('R5.1-1: a deletion in one tab is not undone by another tab of the same person', () => {
  for (const who of [null, A] as const) {
    const name = who ? 'signed in' : 'guest';
    it(`${name}, "Delete my history" in tab 1, tab 2 plays on (with the storage event): tab 2 starts afresh, and its next bet is the only one`, async () => {
      const [r1, r2] = twoRoots();
      const store = memory();
      const db = memDb();
      db.session = who?.id ?? null;
      const owner = who?.id ?? 'guest';
      const t1 = tab(r1, store, db, { person: who });
      const t2 = tab(r2, store, db, { person: who });
      await settle();
      t2.bet();
      t2.bet();
      await settle();
      expect(readDay(store, 1, owner)!.bets).toHaveLength(2);
      await deleteHistory(t1);
      expect(readDay(store, 1, owner)).toBeNull();
      heard(dayKeyOf(owner), store);
      go('#/');
      expect(t2.text('#program-heading')).toBe('Program 1 of 5');
      expect(t2.root.querySelector('.result')).toBeNull();
      t2.bet(false);
      await settle();
      expect(readDay(store, 1, owner)!.bets.map((b) => b.id)).toEqual([ids[0]]);
      if (who) expect(db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0]]);
      t1.session.stop();
      t2.session.stop();
    });

    it(`${name}, the same with no storage event: tab 2's next tap starts it afresh and writes nothing of the deleted bets`, async () => {
      const [r1, r2] = twoRoots();
      const store = memory();
      const db = memDb();
      db.session = who?.id ?? null;
      const owner = who?.id ?? 'guest';
      const t1 = tab(r1, store, db, { person: who });
      const t2 = tab(r2, store, db, { person: who });
      await settle();
      t2.bet();
      t2.bet();
      await settle();
      await deleteHistory(t1);
      go('#/');
      // Tab 2 still shows program 3; its tap finds the record gone, starts afresh, and takes no bet.
      t2.press('It stops');
      await settle();
      expect(readDay(store, 1, owner)?.bets ?? []).toEqual([]);
      expect(readQueue(store, A.id)).toEqual([]);
      expect(t2.text('#program-heading')).toBe('Program 1 of 5');
      if (who) expect(db.mine(A.id)).toEqual([]);
    });
  }

  it('"More programs" bets: tab 2 holding them in memory does not write them back after tab 1\'s delete', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    const t2 = tab(r2, store, db);
    go('#/more');
    t2.press('It stops');
    t2.press('Next program');
    expect(readMore(store, 'guest').played).toHaveLength(1);
    await deleteHistory(t1);
    expect(store.get(moreKeyOf('guest'))).toBeNull();
    heard(moreKeyOf('guest'), store);
    go('#/more');
    t2.press('It stops');
    expect(readMore(store, 'guest').played).toHaveLength(1);
    expect(readDay(store, 1, 'guest')).toBeNull();
    // Tab 2 has written no day record since; tab 1 deletes again: the More bets' own event takes them away in tab 2.
    const shown = t2.text('.card li');
    await deleteHistory(t1);
    go('#/more');
    expect(t2.text('.result h3')).not.toBeNull();
    heard(moreKeyOf('guest'), store);
    expect(t2.text('.result h3')).toBeNull();
    expect(t2.text('.card li')).toBe(shown);
  });

  it('with no storage event, at the bonus step: the bonus or "Just run it" after the delete starts afresh and writes nothing', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const t1 = tab(r1, store, memDb());
    const t2 = tab(r2, store, memDb());
    t2.bet();
    t2.press('It stops');
    // The route is the window's: tab 2's bonus step is drawn again on the way back, from its own memory.
    await deleteHistory(t1);
    go('#/');
    t2.press(MSG.justRun);
    expect(readDay(store, 1, 'guest')).toBeNull();
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
  });

  it('with no storage event, a tab showing another tab\'s open bet: "Just run it" after a third tab\'s delete writes nothing', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const t1 = tab(r1, store, memDb());
    const t2 = tab(r2, store, memDb());
    t1.press('It stops');
    heard(dayKeyOf('guest'), store);
    expect(t2.btn(MSG.justRun)).toBeDefined();
    // A third tab deletes the history (its storage write is not heard).
    dropOwner(store, 'guest');
    t2.press(MSG.justRun);
    expect(readDay(store, 1, 'guest')).toBeNull();
    expect(t2.text('#program-heading')).toBe('Program 1 of 5');
  });

  it.each(['deleted', 'data-deleted'])('"Delete my account" answered %s in tab 1, tab 2 at its bonus step: after both hear the sign-out, nothing of A is left', async (status) => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t1 = tab(r1, store, db, { person: A, fetch: answer(status) });
    const t2 = tab(r2, store, db, { person: A });
    await settle();
    t2.press('It stops');
    expect(t2.btn(MSG.justRun)).toBeTruthy();
    await t1.deleteFetch()('https://auth.example/functions/v1/delete-account', { method: 'POST' });
    db.session = null;
    t1.notify(null);
    t2.notify(null);
    await settle();
    const keys = [dayKeyOf(A.id), pastKeyOf(A.id), moreKeyOf(A.id), queueKeyOf(A.id)].filter((k) => store.get(k) !== null);
    expect(keys).toEqual([]);
    // And at that person's next sign-in here, nothing is sent.
    db.session = A.id;
    t1.notify(A);
    await settle();
    expect(db.calls('insert')).toEqual([]);
  });

  it('nearest cases: a delete with no other tab leaves nothing; another person\'s tab keeps its own records', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    const t1 = tab(r1, store, db);
    t1.bet();
    await deleteHistory(t1);
    expect(readDay(store, 1, 'guest')).toBeNull();
    t1.session.stop();
    // A's tab and the guest's tab: the guest's delete reaches nothing of A's.
    go('#/');
    db.session = A.id;
    const ta = tab(r1, store, db, { person: A });
    const tg = tab(r2, store, db);
    await settle();
    ta.bet();
    tg.bet();
    await settle();
    await deleteHistory(tg);
    heard(dayKeyOf('guest'), store);
    go('#/');
    ta.bet(false);
    expect(readDay(store, 1, A.id)!.bets.map((b) => b.id)).toEqual([ids[0], ids[1]]);
  });

  it('dropOwner: an account\'s queue, or the guest\'s "No" list, goes with the records', () => {
    const store = memory();
    for (const k of [dayKeyOf(A.id), pastKeyOf(A.id), moreKeyOf(A.id), queueKeyOf(A.id), dayKeyOf('guest'), ASKED_KEY]) store.set(k, 'x');
    dropOwner(store, A.id);
    expect([...store.map.keys()]).toEqual([dayKeyOf('guest'), ASKED_KEY]);
    dropOwner(store, 'guest');
    expect([...store.map.keys()]).toEqual([]);
  });
});

describe('R5.1-1: browserStore reads what localStorage holds, so another tab\'s removal is seen', () => {
  it('a key removed by another tab reads as gone, not as this page\'s copy; a full store still reads the page\'s copy', () => {
    const s = browserStore();
    s.set('wis.r1', 'mine');
    localStorage.removeItem('wis.r1'); // another tab
    expect(s.get('wis.r1')).toBeNull();
    localStorage.setItem('wis.r1', 'theirs');
    expect(s.get('wis.r1')).toBe('theirs');
    localStorage.removeItem('wis.r1');
    // Full: localStorage keeps an older value; the page reads its own newer copy until a write goes through again.
    const held = new Map<string, string>([['k', 'old']]);
    let full = true;
    const fake = {
      getItem: (k: string) => held.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error('QuotaExceeded');
        held.set(k, v);
      },
      removeItem: (k: string) => void held.delete(k),
    } as unknown as Storage;
    const f = browserStore(() => fake);
    f.set('k', 'new');
    expect(f.get('k')).toBe('new');
    full = false;
    f.set('k', 'newer');
    held.set('k', 'from another tab');
    expect(f.get('k')).toBe('from another tab');
    f.set('k', 'x');
    f.remove!('k');
    expect(f.get('k')).toBeNull();
  });
});

describe('R5.1-2 and AC-42: signed in, "Download my data" and "Delete my history" once the record is read, with or without rows', () => {
  it('a person with no saved bet: both buttons; the file holds the email, the two times and no rows', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    go('#/stats');
    await settle();
    expect(t.text('.record-empty')).toBe(MSG.noBets);
    expect(t.btn(MSG.deleteHistory)).toBeDefined();
    t.press(MSG.downloadData);
    await settle();
    const file = JSON.parse(t.downloads[0]);
    expect(file).toEqual({ exported_at: new Date(NOW).toISOString(), email: A.email, first_seen: db.people.get(A.id)!.first_seen, last_seen: db.people.get(A.id)!.last_seen, results: [] });
  });

  it('straight after "Delete my history": both buttons still there, and the file has no rows', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    t.bet();
    await settle();
    await deleteHistory(t);
    expect(t.text('.record-empty')).toBe(MSG.noBets);
    expect(t.btn(MSG.deleteHistory)).toBeDefined();
    t.press(MSG.downloadData);
    await settle();
    expect(JSON.parse(t.downloads[0]).results).toEqual([]);
  });

  it('the database emptied on another device, this browser still holding the account\'s bets: "Delete my history" removes them', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const t = tab(oneRoot(), store, db, { person: A });
    await settle();
    t.bet();
    t.bet();
    await settle();
    db.rows.splice(0, db.rows.length);
    t.session.stop();
    const t2 = tab(oneRoot(), store, db, { person: A });
    await settle();
    go('#/stats');
    await settle();
    expect(t2.text('.record-empty')).toBe(MSG.noBets);
    expect(readDay(store, 1, A.id)!.bets).toHaveLength(2);
    t2.press(MSG.deleteHistory);
    (t2.root.querySelector('.delete-confirm') as HTMLButtonElement).click();
    await settle();
    expect(readDay(store, 1, A.id)?.bets ?? []).toEqual([]);
  });

  it('nearest case: signed out with no bets there are no buttons; with bets, "Delete my history" and no download', async () => {
    const t = tab(oneRoot(), memory(), memDb());
    go('#/stats');
    await settle();
    expect(t.btn(MSG.deleteHistory)).toBeUndefined();
    expect(t.btn(MSG.downloadData)).toBeUndefined();
    go('#/');
    t.bet();
    go('#/stats');
    await settle();
    expect(t.btn(MSG.deleteHistory)).toBeDefined();
    expect(t.btn(MSG.downloadData)).toBeUndefined();
  });
});

describe('R5.1-3: "Yes" after an earlier "No" moves every newer bet of the guest', () => {
  for (const accountDay of [true, false]) {
    it(`no bet is lost (${accountDay ? 'the account has a day record here' : 'no account day record here'})`, async () => {
      const store = memory();
      const db = memDb();
      const t = tab(oneRoot(), store, db);
      t.bet();
      t.bet();
      db.session = A.id;
      t.notify(A);
      await settle();
      t.press(MSG.no);
      db.session = null;
      t.notify(null);
      await settle();
      if (!accountDay) store.remove!(dayKeyOf(A.id));
      t.bet(false);
      db.session = A.id;
      t.notify(A);
      await settle();
      expect(t.text('.guest-offer p')).toBe(guestOfferWords(1));
      t.press(MSG.yes);
      await settle();
      expect(db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[2]]);
      expect(readQueue(store, A.id)).toEqual([]);
      expect(readPast(store, A.id).days.find((d) => d.day === 1)!.bets.map((b) => b.id)).toEqual([ids[2]]);
      // The bets answered "No" stay the guest's.
      expect(readPast(store, 'guest').days[0].bets.map((b) => b.id)).toEqual([ids[0], ids[1]]);
    });
  }

  it('units: a moving bet after one answered "No" goes to the account\'s past results and is queued; nearest case, no "No": placed in order', () => {
    const t = NOW;
    const bet = (k: number): Bet => ({ id: ids[k], side: 'stops', stake: 10, correct: true, bonus: null, bonusCorrect: null, chipsDelta: 10, at: '2026-12-26T10:00:00.000Z' });
    const s = memory();
    writeDay(s, { v: 1, owner: 'guest', day: 1, ids, bets: [bet(0), bet(1), bet(2)], at: 3 }, t);
    markAsked(s, [rowOfDaily(bet(0), 1)]);
    const q = moveGuestToAccount(s, A.id, t);
    expect(q.map((r) => r.puzzle_id)).toEqual([ids[1], ids[2]]);
    expect(readDay(s, 1, A.id)).toBeNull();
    expect(readPast(s, A.id).days[0].bets.map((b) => b.id)).toEqual([ids[1], ids[2]]);
    const s2 = memory();
    writeDay(s2, { v: 1, owner: 'guest', day: 1, ids, bets: [bet(0), bet(1)], at: 2 }, t);
    expect(moveGuestToAccount(s2, A.id, t).map((r) => r.puzzle_id)).toEqual([ids[0], ids[1]]);
    expect(readDay(s2, 1, A.id)!.bets.map((b) => b.id)).toEqual([ids[0], ids[1]]);
    expect(readPast(s2, A.id).days).toEqual([]);
    // The account's day of the same date, with a gap the guest cannot fill in order: the rest goes to the past.
    const s3 = memory();
    writeDay(s3, { v: 1, owner: A.id, day: 1, ids, bets: [bet(0)], at: 1 }, t);
    writeDay(s3, { v: 1, owner: 'guest', day: 1, ids, bets: [bet(0), bet(1), bet(2)], at: 3 }, t);
    markAsked(s3, [rowOfDaily(bet(1), 1)]);
    expect(moveGuestToAccount(s3, A.id, t).map((r) => r.puzzle_id)).toEqual([ids[2]]);
    expect(readDay(s3, 1, A.id)!.bets.map((b) => b.id)).toEqual([ids[0]]);
    expect(readPast(s3, A.id).days[0].bets.map((b) => b.id)).toEqual([ids[2]]);
    // A bet the account already has in its past results is not queued twice.
    const s4 = memory();
    keepPast(s4, { v: 1, owner: A.id, day: 1, ids, bets: [bet(2)], at: 0 });
    writeDay(s4, { v: 1, owner: 'guest', day: 1, ids, bets: [bet(0), bet(1), bet(2)], at: 3 }, t);
    markAsked(s4, [rowOfDaily(bet(0), 1)]);
    expect(moveGuestToAccount(s4, A.id, t).map((r) => r.puzzle_id)).toEqual([ids[1]]);
  });
});

describe('R5.1-4: with a sign-in stored, the first page waits for it', () => {
  it('"Checking your record..." on Today and More, waiting screens on My record and the admin panel, no bet; then the person\'s page', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const waits: (() => void)[] = [];
    const t = tab(oneRoot(), store, db, { person: A, signInStored: true, signInWait: (fn) => (waits.push(fn), () => waits.splice(waits.indexOf(fn), 1)) });
    expect(t.text('.checking-record')).toBe(MSG.checkingRecord);
    expect(t.btn('It stops')).toBeUndefined();
    go('#/more');
    expect(t.text('.checking-record')).toBe(MSG.checkingRecord);
    expect(t.btn('It stops')).toBeUndefined();
    go('#/p/150');
    expect(t.btn('It stops')).toBeUndefined();
    go('#/stats');
    await settle();
    expect(t.text('.record-loading')).toBe(MSG.readingRecord);
    go('#/admin');
    expect(t.text('.admin-loading')).toBe(MSG.adminLoading);
    expect(db.calls('admin')).toEqual([]);
    go('#/');
    expect(waits).toHaveLength(1);
    t.attach();
    await settle();
    expect(waits).toHaveLength(0);
    expect(t.text('#signin')).toBe('');
    expect(t.btn('It stops')).toBeDefined();
    t.bet(false);
    await settle();
    expect(readDay(store, 1, 'guest')?.bets ?? []).toEqual([]);
    expect(readDay(store, 1, A.id)!.bets).toHaveLength(1);
    expect(t.root.querySelector('.guest-offer')).toBeNull();
  });

  it('the stored sign-in turns out empty (null): the guest plays; the wait\'s end, or sign-in failing to load, does the same', async () => {
    const t = tab(oneRoot(), memory(), memDb(), { person: null, signInStored: true, signInWait: () => () => undefined });
    t.attach();
    expect(t.btn('It stops')).toBeDefined();
    t.session.stop();
    let fire = () => undefined as void;
    const t2 = tab(oneRoot(), memory(), memDb(), { signInStored: true, signInWait: (fn) => ((fire = fn), () => undefined) });
    go('#/stats');
    expect(t2.text('.record-loading')).toBe(MSG.readingRecord);
    fire();
    await settle();
    expect(t2.text('.record-empty')).toBe(MSG.noBets);
    t2.session.stop();
    const t3 = tab(oneRoot(), memory(), memDb(), { signInStored: true, signInWait: () => () => undefined });
    t3.session.release();
    expect(t3.btn('It stops')).toBeDefined();
    expect(SIGNIN_WAIT_MS).toBe(10_000);
  });

  it('nearest case: no sign-in stored, the side buttons are live at once', () => {
    const t = tab(oneRoot(), memory(), memDb(), { signInStored: false });
    expect(t.btn('It stops')).toBeDefined();
    expect(t.text('.checking-record')).toBeNull();
  });

  it('signInStored looks for supabase-js\'s key for the build\'s address, without loading it', () => {
    expect(signInKeyOf('https://auth.hintwise.org')).toBe('sb-auth-auth-token');
    expect(signInKeyOf('http://crowd.wis.test')).toBe('sb-crowd-auth-token');
    const env = { url: 'https://auth.hintwise.org', anonKey: 'k' };
    expect(signInStored(env, () => ({ getItem: (k: string) => (k === 'sb-auth-auth-token' ? '{}' : null) }))).toBe(true);
    expect(signInStored(env, () => ({ getItem: () => null }))).toBe(false);
    expect(signInStored(env, () => ({ getItem: () => '' }))).toBe(false);
    expect(signInStored(null, () => ({ getItem: () => '{}' }))).toBe(false);
    expect(
      signInStored(env, () => {
        throw new Error('blocked');
      }),
    ).toBe(false);
    localStorage.setItem('sb-auth-auth-token', '{}');
    expect(signInStored(env)).toBe(true);
    localStorage.removeItem('sb-auth-auth-token');
  });
});

describe('R5.1-5 and CR-6: the README says what the privacy note says', () => {
  it('the bets as stored, the sign-in kept in the browser, and "Delete my account" with data-deleted', () => {
    const readme = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
    expect(readme).toContain('whether it was one of today\'s five or from "More programs", your side, your stake, any bonus guess and whether it was right, whether you were right, the chips, and when the bet was saved');
    expect(readme).toContain('if another app on HintWise\'s shared sign-in still uses your sign-in, it deletes your data here but keeps the sign-in, and its message says so');
    // CR-9 and CR-10 (milestone 7): the same facts as the note, with the keys named.
    for (const words of [
      'it keeps your sign-in (`sb-auth-auth-token`), until you press "Sign out" or the sign-in ends',
      'if you have used Google sign-in, Google\'s own id for you',
      'a random id for this browser (`hintwise.browserId`), which the sign-in service uses against abuse',
      'it stays after "Sign out", "Delete my account" and "Delete my history", until you clear the site\'s data',
      'The time of your last code request (`hintwise.signInCodeAt`, a time only, not your address or the code) is kept until your next sign-in',
      'after a Google sign-in it may also hold the key Google gave for that sign-in',
      'Signing in with Google keeps a one-time value that checks Google\'s answer. It holds nothing about you and cannot be used again once Google has sent you back, and it stays until you sign out or clear the site\'s data',
      'logs each request for a code for 30 days, then deletes it when a later request is logged; the log holds your email address, your network address and the browser id only as keyed hashes',
      'an unused code is deleted an hour or more after its 10 minutes are up',
      'a list of program numbers (`wis.counted`): the programs bet on here and, once you sign in, every program in your saved record, so that no bet is counted twice',
      'For the last 20 of them it also keeps the counts the database sent back and when the bet was sent (`wis.crowd.said`',
      'The list holds no side and no result, and it stays after "Delete my history", "Sign out" and "Delete my account", until you clear the site\'s data',
    ])
      expect(readme, words).toContain(words);
    for (const gone of ['the key that shows it is you', 'until Google sends you back', 'nothing about who bet']) expect(readme, gone).not.toContain(gone);
  });
});

describe('R5.1-6: "Yes" on the guest offer leaves an open bonus step as it is', () => {
  it('pressed at the account\'s bonus step: the bonus can still be chosen; the guest\'s bet of program 2 is queued and kept, not lost', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db);
    t.bet();
    t.bet();
    db.session = A.id;
    db.fail('insert');
    t.notify(A);
    await settle();
    t.press('It stops');
    t.press(MSG.yes);
    await settle();
    const open = readDay(store, 1, A.id)!.bets;
    expect(open.map((b) => [b.id, b.open ?? false])).toEqual([[ids[0], true]]);
    const choice = [...t.root.querySelectorAll<HTMLButtonElement>('.bonus button')].find((b) => b.textContent !== MSG.justRun)!;
    choice.click();
    await settle();
    const mine = readDay(store, 1, A.id)!.bets;
    expect(mine[0].bonus).not.toBeNull();
    expect(mine[0].open).toBeUndefined();
    // The guest's program 1 lost to the account's; its program 2 waits in the past results and the queue.
    expect(readPast(store, A.id).days[0].bets.map((b) => b.id)).toEqual([ids[1]]);
    expect(readQueue(store, A.id).map((r) => r.puzzle_id).sort()).toEqual([ids[0], ids[1]].sort());
    db.fail('insert', false);
  });

  it('nearest case: "Yes" with no bonus step open: the page takes the moved bets and moves on, with no remount', async () => {
    const store = memory();
    const db = memDb();
    const tracked: string[] = [];
    const t = tab(oneRoot(), store, db, { track: (n) => void tracked.push(n) });
    t.bet();
    t.bet();
    db.session = A.id;
    t.notify(A);
    await settle();
    const touches = db.calls('touch').length;
    tracked.length = 0;
    t.press(MSG.yes);
    await settle();
    expect(t.text('#program-heading')).toBe('Program 3 of 5');
    expect(db.mine(A.id).map((r) => r.puzzle_id)).toEqual([ids[0], ids[1]]);
    expect(db.calls('touch')).toHaveLength(touches);
    expect(tracked).toEqual([]);
  });

  it('"Yes" on My record and on "More programs": the screen reads the moved bets', async () => {
    const store = memory();
    const db = memDb();
    const t = tab(oneRoot(), store, db, {});
    go('#/more');
    t.press('It stops');
    go('#/stats');
    db.session = A.id;
    t.notify(A);
    await settle();
    expect(t.text('.record-empty')).toBe(MSG.noBets);
    t.press(MSG.yes);
    await settle();
    expect(t.text('.record-numbers')).toContain('Bets on "More programs"1');
    go('#/more');
    expect(t.text('.card li')).not.toBeNull();
  });
});

describe('R5.1-7: "Delete my account" acts on the person who asked', () => {
  it('answered after another tab signed B in: A\'s records go, B\'s stay (B\'s unsent save included)', async () => {
    const store = memory();
    const db = memDb();
    db.session = B.id;
    let release: () => void = () => undefined;
    const held = () => new Promise<Response>((ok) => (release = () => ok(new Response(JSON.stringify({ status: 'deleted' }), { headers: { 'content-type': 'application/json' } }))));
    const t = tab(oneRoot(), store, db, { person: B, fetch: held });
    await settle();
    db.fail('insert');
    t.bet(false);
    await settle();
    db.session = A.id;
    t.notify(A);
    await settle();
    t.bet(false);
    await settle();
    const p = t.deleteFetch()('https://auth.example/functions/v1/delete-account', { method: 'POST' });
    db.session = B.id;
    t.notify(B);
    await settle();
    release();
    await p;
    expect(readQueue(store, B.id)).toHaveLength(1);
    expect(readDay(store, 1, B.id)!.bets).toHaveLength(1);
    for (const k of [dayKeyOf(A.id), queueKeyOf(A.id)]) expect(store.get(k)).toBeNull();
    // B's page plays on: its next bet is written.
    t.press('Next program');
    t.bet(false);
    expect(readDay(store, 1, B.id)!.bets).toHaveLength(2);
  });
});

describe('R5.1-8 (a): the bet settled at a change of person is this tab\'s own', () => {
  it('tab 1 at its bonus step, tab 2 showing it locked, both hear the sign-out: one bet event, from tab 1', async () => {
    const [r1, r2] = twoRoots();
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const calls: string[] = [];
    const t1 = tab(r1, store, db, { person: A, track: (n) => void calls.push(`1:${n}`) });
    const t2 = tab(r2, store, db, { person: A, track: (n) => void calls.push(`2:${n}`) });
    await settle();
    t1.press('It stops');
    heard(dayKeyOf(A.id), store);
    expect(t2.btn(MSG.justRun)).toBeDefined();
    db.session = null;
    t1.notify(null);
    t2.notify(null);
    await settle();
    expect(calls).toEqual(['1:bet']);
    expect(readDay(store, 1, A.id)!.bets.map((b) => [b.side, b.open ?? false])).toEqual([['stops', false]]);
    expect(readQueue(store, A.id).map((r) => [r.puzzle_id, r.correct])).toEqual([[ids[0], right(0)]]);
  });
});

describe('R5.1-8 (a), the case the check is for: a tab away from Today, its bonus step left open, when the open bet becomes another tab\'s', () => {
  it('tab 2 at its bonus step goes to "Why?"; another tab settles that bet and opens the next; at the sign-out tab 2 settles nothing and reports nothing', async () => {
    const store = memory();
    const db = memDb();
    db.session = A.id;
    const calls: string[] = [];
    const t2 = tab(oneRoot(), store, db, { person: A, track: (n) => void calls.push(n) });
    await settle();
    t2.press('It stops');
    go('#/why');
    // Another tab: program 1 settled as "Just run it", program 2 bet and open there.
    const p1 = readDay(store, 1, A.id)!.bets[0];
    const settled: Bet = { ...p1 };
    delete settled.open;
    const theirs: Bet = { id: ids[1], side: 'forever', stake: 10, correct: !right(1), bonus: null, bonusCorrect: null, chipsDelta: right(1) ? -10 : 10, at: '2026-12-26T12:00:05.000Z', open: true };
    writeDay(store, { v: 1, owner: A.id, day: 1, ids, bets: [settled, theirs], at: 1 }, NOW);
    heard(dayKeyOf(A.id), store);
    calls.length = 0;
    db.session = null;
    t2.notify(null);
    await settle();
    expect(calls).toEqual([]);
    expect(readDay(store, 1, A.id)!.bets[1].open).toBe(true);
    expect(readQueue(store, A.id)).toEqual([]);
  });
});

describe('R5.1-9: no Playwright run artefacts in the repository', () => {
  it('the app ignores test-results/ and playwright-report/', () => {
    expect(readFileSync('.gitignore', 'utf8').split('\n')).toEqual(expect.arrayContaining(['test-results/', 'playwright-report/']));
  });
});

// Keep the shared helpers honest.
it('dayDate of day 1 is the first set\'s date', () => expect(dayDate(1)).toBe('2026-12-26'));
it('writeMore and readMore round-trip a More bet', () => {
  const s = memory();
  writeMore(s, { v: 1, owner: 'guest', played: [{ id: 150, side: 'stops', correct: true, at: '2026-12-26T10:00:00.000Z' }] });
  expect(readMore(s, 'guest').played).toHaveLength(1);
});
