// @vitest-environment jsdom
/**
 * The account controller (src/ui/account.ts) with a fake sign-in and a fake account API that, like the live service,
 * writes as the person signed in when a request is made: AC-32 (touch_person once per sign-in, the merge, invalid and
 * failed records, the key cleared, at most once per person), S3-2 (the question, Yes and No), AC-33 (loading, error,
 * Try again, a failed save), AC-34 (a change of person in the middle of a merge, "Sign out", the notebook rule of S3-4,
 * the route kept for Google), S3-1 (claimed records never shown signed out, and removed by every delete).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASES } from '../src/core/cases';
import { declinedTag, parseKey, PROGRESS_KEY, serialiseKey, type Solve, type StoredKey } from '../src/core/progress';
import type { AuthLink, Person, Tabs } from '../src/ui/account';
import { Account, browserTabs, connectSignIn, forgetRouteOnReturn, keepRoute, RETURN_KEY, sessionHint, TAB_PERSON_KEY, TABS_LATE_MS, takeRoute, watchPresses } from '../src/ui/account';
import { DRAFT_KEY } from '../src/ui/make-view';
import { localKey, type LocalKey } from '../src/ui/progress-store';
import { A, B, FakeLink, flush } from './fake-link';


const stored = () => JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? 'null');
const guest = (solves: Record<string, Solve>) => localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves }));

let link: FakeLink;
let account: Account;
function start(person: Person | null, known = false) {
  link = new FakeLink();
  link.person = person;
  account = new Account(window, localKey(window), { known });
  account.attach(link);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(() => vi.restoreAllMocks());

describe('AC-32 touch_person: once for each sign-in', () => {
  it('once for a page load with a session; none for SIGNED_IN sent again; one for a sign-in on the open page', async () => {
    start(A);
    expect(account.signedIn()).toBeNull();
    await flush();
    expect(account.signedIn()).toBe(true);
    expect(link.touches).toEqual([A.id]);
    // The library sends SIGNED_IN again when the tab becomes visible, and INITIAL_SESSION at a load.
    link.emit(A);
    link.emit({ ...A });
    expect(link.touches).toEqual([A.id]);
    link.emit(null);
    link.emit(B);
    await flush();
    expect(link.touches).toEqual([A.id, B.id]);
  });

  it('a page load signed out calls nothing; a failed call changes nothing on the page', async () => {
    start(null);
    await flush();
    expect(link.touches).toEqual([]);
    expect(account.signedIn()).toBe(false);
    link.failTouch = true;
    link.emit(A);
    await flush();
    expect(account.signedIn()).toBe(true);
    expect(account.state()).toBe('ready');
  });
});

describe('AC-32 and S3-2 the merge', () => {
  it('asks once before guest records join; Yes claims them under the person\'s id, sends them, and clears the key', async () => {
    guest({ '01': { lines: 1, tries: 2 }, '07': { lines: 3, tries: 4 } });
    start(A);
    await flush();
    expect(account.pendingQuestion()).toEqual({ user: A.id, count: 2 });
    expect(link.sent).toEqual([]);
    // Signed in, the guest records are not the account's.
    expect(account.read()).toEqual({});
    let release!: () => void;
    link.hold = new Promise((r) => (release = r));
    account.answer(true);
    expect(account.pendingQuestion()).toBeNull();
    // From the start of the merge the records hold the person's id.
    expect(stored()).toEqual({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 1, tries: 2 }, '07': { lines: 3, tries: 4 } } } });
    release();
    link.hold = null;
    await flush();
    expect(link.sent.map((s) => [s.user, s.id])).toEqual([
      [A.id, '01'],
      [A.id, '07'],
    ]);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(account.read()).toEqual({ '01': { lines: 1, tries: 2 }, '07': { lines: 3, tries: 4 } });
  });

  it('the list shows what record_solve returns: the better of the two', async () => {
    guest({ '01': { lines: 2, tries: 2 } });
    start(A);
    link.rows.set(A.id, new Map([['01', { case_id: '01', lines: 1, tries: 5, solved_at: '2026-12-01T00:00:00Z' }]]));
    await flush();
    account.answer(true);
    await flush();
    expect(account.read()).toEqual({ '01': { lines: 1, tries: 5 } });
  });

  it('No leaves them this browser\'s, and the page does not ask again about them; a new guest record is asked about', async () => {
    guest({ '01': { lines: 1, tries: 2 } });
    start(A);
    await flush();
    account.answer(false);
    await flush();
    expect(link.sent).toEqual([]);
    // Kept under a tag of A's id, not the id (R5.1-5).
    expect(stored()).toEqual({ solves: { '01': { lines: 1, tries: 2 } }, declined: { [declinedTag(A.id)]: ['01'] } });
    expect(localStorage.getItem(PROGRESS_KEY)).not.toContain(A.id);
    // A later load with the same session: no question.
    start(A);
    await flush();
    expect(account.pendingQuestion()).toBeNull();
    // Signed out, they are the browser's progress.
    link.emit(null);
    expect(account.read()).toEqual({ '01': { lines: 1, tries: 2 } });
    account.record('05', { lines: 1, tries: 1 });
    await flush();
    start(A);
    await flush();
    expect(account.pendingQuestion()).toEqual({ user: A.id, count: 2 });
    // Another person is asked about all of them.
    start(B);
    await flush();
    expect(account.pendingQuestion()).toEqual({ user: B.id, count: 2 });
  });

  it('R5.1-5: after A\'s No, A signs out and B signs in: A\'s id is nowhere in localStorage, B is asked, and A is still not asked again', async () => {
    guest({ '01': { lines: 1, tries: 2 } });
    start(A);
    await flush();
    account.answer(false);
    account.signOutPressed();
    link.emit(null);
    link.emit(B);
    await flush();
    expect(account.pendingQuestion()).toEqual({ user: B.id, count: 1 });
    account.answer(false);
    expect(JSON.stringify({ ...localStorage })).not.toContain(A.id);
    expect(JSON.stringify({ ...localStorage })).not.toContain(B.id);
    expect(Object.keys(stored().declined).sort()).toEqual([declinedTag(A.id), declinedTag(B.id)].sort());
    // A signs in again on this browser: A's No still holds.
    account.signOutPressed();
    link.emit(null);
    link.emit(A);
    await flush();
    expect(account.pendingQuestion()).toBeNull();
  });

  it('R5.1-5: the tag is the same for one id and differs between ids; a key written with a raw id, or a damaged tag, is not read as a No', () => {
    expect(declinedTag(A.id)).toBe(declinedTag(`${A.id}`));
    expect(declinedTag(A.id)).toMatch(/^[0-9a-f]{16}$/);
    expect(declinedTag(A.id)).not.toBe(declinedTag(B.id));
    // Ids that differ in one character only, at the start and at the end.
    expect(declinedTag('10000000-0000-4000-8000-00000000000a')).not.toBe(declinedTag(A.id));
    expect(declinedTag('00000000-0000-4000-8000-00000000000c')).not.toBe(declinedTag(B.id));
    const ids = new Set(['01']);
    const raw = (declined: unknown) => parseKey(JSON.stringify({ solves: { '01': { lines: 1, tries: 1 } }, declined }), ids).declined;
    expect(raw({ [A.id]: ['01'] })).toEqual({});
    expect(raw({ [declinedTag(A.id)]: ['01', '99', 7] })).toEqual({ [declinedTag(A.id)]: ['01'] });
    expect(raw({ [declinedTag(A.id).toUpperCase()]: ['01'], [`${declinedTag(A.id)}0`]: ['01'] })).toEqual({});
  });

  it('a record the page finds invalid is dropped; one refused with 22023 is dropped; any other failure stays for the next load', async () => {
    localStorage.setItem(
      PROGRESS_KEY,
      JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 0, tries: 1 }, '02': { lines: 1, tries: 1 }, '03': { lines: 1, tries: 1 }, '04': { lines: '1', tries: 1 }, '1': { lines: 1, tries: 1 } } } }),
    );
    start(A);
    link.recordAnswer = (id) => (id === '02' ? { ok: false, invalid: true } : id === '03' ? { ok: false, invalid: false } : null);
    await flush();
    // Claimed records are sent without a question: the person said yes when they were claimed.
    expect(account.pendingQuestion()).toBeNull();
    expect(link.sent.map((s) => s.id)).toEqual(['02', '03']);
    expect(stored()).toEqual({ solves: {}, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } });
    // The next load sends it again, and once it is saved the key is cleared.
    start(A);
    await flush();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(account.read()).toEqual({ '03': { lines: 1, tries: 1 } });
  });

  it('runs at most once for each person in a page load (SIGNED_IN twice); a second sign-in of the same person sends what still waits, without asking again (R6.1-3 c)', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '05': { lines: 1, tries: 1 } }, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } }));
    start(A);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    await flush();
    expect(account.pendingQuestion()).toEqual({ user: A.id, count: 1 });
    account.answer(false);
    link.emit(A);
    link.emit(A);
    await flush();
    expect(link.sent).toHaveLength(1);
    // The session ends by itself (no "Sign out" press), and A signs in again in the same page load.
    link.emit(null);
    link.emit(A);
    await flush();
    expect(link.sent.map((x) => x.id)).toEqual(['03', '03']);
    expect(account.pendingQuestion()).toBeNull();
    expect(account.unsavedCount()).toBe(1);
  });
});

describe('AC-34 a change of person', () => {
  it('A signs out and B signs in while A\'s merge is held: nothing of A is kept, and none of A\'s claimed records reaches B', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } } } }));
    let release!: () => void;
    start(A);
    link.hold = new Promise((r) => (release = r));
    await flush();
    expect(link.sent.map((s) => s.id)).toEqual(['01']);
    // "Sign out" is pressed (the capture listener), then the library signs out: A's unsaved records are deleted at
    // once, not left for whoever signs in next. Then B signs in.
    account.signOutPressed();
    link.emit(null);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    link.emit(B);
    release();
    link.hold = null;
    await flush();
    // The held request was A's (sent with A's token); nothing else was sent, and nothing reached B's rows.
    expect(link.sent.map((s) => [s.user, s.id])).toEqual([[A.id, '01']]);
    expect(link.rows.get(B.id)?.size ?? 0).toBe(0);
    expect(account.read()).toEqual({});
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(A.id);
  });

  it('another person\'s sign-in deletes the last person\'s unsaved records instead of handing them on', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '05': { lines: 1, tries: 1 } }, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 } } } }));
    start(B);
    await flush();
    expect(link.sent).toEqual([]);
    expect(stored()).toEqual({ solves: { '05': { lines: 1, tries: 1 } } });
    expect(account.pendingQuestion()).toEqual({ user: B.id, count: 1 });
  });

  it('an answer that comes back after the change is not shown to the next person', async () => {
    start(A);
    await flush();
    let release!: () => void;
    link.hold = new Promise((r) => (release = r));
    const saved = account.record('04', { lines: 1, tries: 1 });
    link.emit(B);
    release();
    expect(await saved).toBe(false);
    expect(account.read()).toEqual({});
  });

  it('R5.1-4 (P1): A\'s "Delete my progress" that answers after B signed in leaves B\'s claimed records in the key', async () => {
    start(A);
    await flush();
    let release!: () => void;
    link.deleteHold = new Promise<void>((r) => (release = r));
    const deletion = account.deleteProgress();
    await flush();
    account.signOutPressed();
    link.emit(null);
    guest({ '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } });
    link.recordAnswer = () => ({ ok: false, invalid: false });
    link.emit(B);
    await flush();
    account.answer(true);
    await flush();
    expect(stored().pending).toEqual({ user: B.id, solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } } });
    release();
    await deletion;
    expect(stored().pending).toEqual({ user: B.id, solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } } });
    // The nearest case: the same deletion with no change of person removes this person's claimed records.
    link.emit(null);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '03': { lines: 1, tries: 1 } } } }));
    link.emit(A);
    await flush();
    await account.deleteProgress();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('R5.1-4 (P6): "Delete my progress" while the merge sends: the save in flight answers first, nothing more is sent, and no row is left or shown', async () => {
    guest({ '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } });
    start(A);
    await flush();
    let release!: () => void;
    link.hold = new Promise((r) => (release = r));
    account.answer(true);
    await flush();
    expect(link.sent.map((x) => x.id)).toEqual(['01']);
    let deleted = false;
    const deleteSolves = link.api.deleteSolves;
    link.api.deleteSolves = async (user) => {
      // The server runs the deletion only after the save that was in flight.
      expect(link.rows.get(A.id)?.has('01')).toBe(true);
      deleted = true;
      return deleteSolves(user);
    };
    const deletion = account.deleteProgress();
    await flush();
    expect(deleted).toBe(false);
    release();
    link.hold = null;
    await deletion;
    await flush();
    expect(deleted).toBe(true);
    expect(link.sent.map((x) => x.id)).toEqual(['01']);
    expect(link.rows.get(A.id)!.size).toBe(0);
    expect(account.read()).toEqual({});
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('R5.1-4: a read of the records that answers after "Delete my progress" is not shown; a failed deletion reads them again', async () => {
    link = new FakeLink();
    link.person = A;
    link.rows.set(A.id, new Map([['05', { case_id: '05', lines: 1, tries: 1, solved_at: 'x' }]]));
    let release!: () => void;
    let held = new Promise<void>((r) => (release = r));
    let mode: 'hold' | 'fail' | 'go' = 'hold';
    const solves = link.api.solves;
    link.api.solves = async (user) => {
      const rows = await solves(user);
      if (mode === 'fail') throw new Error('down');
      if (mode === 'hold') await held;
      return rows;
    };
    account = new Account(window, localKey(window), { known: false });
    account.attach(link);
    await flush();
    expect(account.state()).toBe('loading');
    await account.deleteProgress();
    expect(account.state()).toBe('ready');
    release();
    await flush();
    expect(account.read()).toEqual({});
    // A deletion that fails while a read waits: that read is dropped, and the page reads again.
    link.rows.get(A.id)!.set('06', { case_id: '06', lines: 2, tries: 1, solved_at: 'x' });
    mode = 'fail';
    link.emit(null);
    link.emit(A);
    await flush();
    expect(account.state()).toBe('error');
    held = new Promise<void>((r) => (release = r));
    mode = 'hold';
    account.retry();
    await flush();
    expect(account.state()).toBe('loading');
    mode = 'go';
    link.api.deleteSolves = async () => {
      throw new Error('down');
    };
    await expect(account.deleteProgress()).rejects.toThrow('down');
    await flush();
    expect(account.state()).toBe('ready');
    expect(account.read()).toEqual({ '06': { lines: 2, tries: 1 } });
    release();
    await flush();
    expect(account.read()).toEqual({ '06': { lines: 2, tries: 1 } });
  });

  it('R5.1-4: a deletion waiting for a save is not sent when the person changes meanwhile', async () => {
    start(A);
    await flush();
    let release!: () => void;
    link.hold = new Promise((r) => (release = r));
    const saved = account.record('04', { lines: 1, tries: 1 });
    let calls = 0;
    const deleteSolves = link.api.deleteSolves;
    link.api.deleteSolves = async (user) => (calls++, deleteSolves(user));
    const deletion = account.deleteProgress();
    account.signOutPressed();
    link.emit(null);
    release();
    link.hold = null;
    expect(await saved).toBe(false);
    await expect(deletion).rejects.toThrow('the person changed');
    expect(calls).toBe(0);
  });

  it('R5.2-4: a read started while the deletion waits for a save, answered after the deletion, is not shown', async () => {
    link = new FakeLink();
    link.person = A;
    link.rows.set(A.id, new Map([['05', { case_id: '05', lines: 1, tries: 1, solved_at: 'x' }]]));
    const solves = link.api.solves;
    let mode: 'fail' | 'hold' = 'fail';
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    link.api.solves = async (user) => {
      if (mode === 'fail') throw new Error('down');
      const rows = await solves(user);
      await held;
      return rows;
    };
    account = new Account(window, localKey(window), { known: false });
    account.attach(link);
    await flush();
    expect(account.state()).toBe('error');
    // A save in flight, so the deletion waits.
    let releaseSave!: () => void;
    link.hold = new Promise((r) => (releaseSave = r));
    const saved = account.record('04', { lines: 1, tries: 1 });
    await flush();
    const deletion = account.deleteProgress();
    await flush();
    // "Try again" (#/data's error line) while the deletion waits: a read starts, and is held.
    mode = 'hold';
    account.retry();
    expect(account.state()).toBe('loading');
    releaseSave();
    link.hold = null;
    expect(await saved).toBe(true);
    await deletion;
    expect(link.rows.get(A.id)!.size).toBe(0);
    expect(account.read()).toEqual({});
    // The read answers with the rows from before the deletion: they are not shown.
    release();
    await flush();
    expect(account.read()).toEqual({});
    expect(account.state()).toBe('ready');
  });

  it('R5.2-4, nearest case: a read started after the deletion is shown', async () => {
    start(A);
    await flush();
    link.rows.get(A.id)!.set('05', { case_id: '05', lines: 1, tries: 1, solved_at: 'x' });
    await account.deleteProgress();
    link.rows.get(A.id)!.set('06', { case_id: '06', lines: 2, tries: 1, solved_at: 'x' });
    link.failReads = true;
    link.emit(null);
    link.emit(A);
    await flush();
    expect(account.state()).toBe('error');
    link.failReads = false;
    account.retry();
    await flush();
    expect(account.read()).toEqual({ '06': { lines: 2, tries: 1 } });
  });

  it('S3-1: claimed records are never shown or counted signed out', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '05': { lines: 1, tries: 1 } }, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 } } } }));
    start(null);
    await flush();
    expect(account.read()).toEqual({ '05': { lines: 1, tries: 1 } });
    expect(account.deviceProgress()).toEqual({ '05': { lines: 1, tries: 1 } });
    expect(link.sent).toEqual([]);
  });
});

describe('AC-34 and S3-4 the notebook being written', () => {
  it('is cleared by "Sign out"; kept at the tab\'s first sign-in and after a "Sign out" press, then for the same person', async () => {
    start(null);
    await flush();
    sessionStorage.setItem(DRAFT_KEY, 'mine');
    const cleared: boolean[] = [];
    account.onPerson((c) => cleared.push(c));
    link.emit(A);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('mine');
    expect(sessionStorage.getItem(TAB_PERSON_KEY)).toBe(A.id);
    account.signOutPressed();
    link.emit(null);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(sessionStorage.getItem(TAB_PERSON_KEY)).toBeNull();
    // A guest writes a new notebook, then signs in as B with the emailed code: kept.
    sessionStorage.setItem(DRAFT_KEY, 'guest');
    link.emit(B);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('guest');
    link.emit(B);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('guest');
    expect(cleared).toEqual([false, true, false]);
  });

  it('is cleared when another person\'s session replaces this one (another tab), or follows one that ended without a press', async () => {
    start(A);
    await flush();
    sessionStorage.setItem(DRAFT_KEY, 'mine');
    const cleared: boolean[] = [];
    account.onPerson((c) => cleared.push(c));
    link.emit(B);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    sessionStorage.setItem(DRAFT_KEY, 'B wrote');
    // B's session ends without a press (it expired), and A signs in.
    link.emit(null);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBe('B wrote');
    link.emit(A);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(cleared).toEqual([true, false, true]);
  });
});

describe('AC-33 the account\'s records', () => {
  it('loading, then ready; a failed read is an error until "Try again" reads them', async () => {
    start(A);
    link.rows.set(A.id, new Map([['07', { case_id: '07', lines: 2, tries: 3, solved_at: 'x' }], ['99', { case_id: '99', lines: 1, tries: 1, solved_at: 'x' }]]));
    link.failReads = true;
    expect(account.state()).toBe('loading');
    const states: string[] = [];
    account.subscribe(() => states.push(account.state()));
    await flush();
    expect(account.state()).toBe('error');
    link.failReads = false;
    account.retry();
    expect(account.state()).toBe('loading');
    await flush();
    expect(account.state()).toBe('ready');
    // A row for a case that does not exist is not shown.
    expect(account.read()).toEqual({ '07': { lines: 2, tries: 3 } });
    expect(states).toContain('error');
    account.retry();
    expect(account.state()).toBe('ready');
  });

  it('a solve signed in goes to record_solve and never to the key; a failure answers false', async () => {
    start(A);
    await flush();
    expect(await account.record('09', { lines: 2, tries: 2 })).toBe(true);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(account.read()).toEqual({ '09': { lines: 2, tries: 2 } });
    link.recordAnswer = () => ({ ok: false, invalid: false });
    expect(await account.record('10', { lines: 2, tries: 2 })).toBe(false);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('a solve before the sign-in library answers waits for it; signed out it is kept in this browser', async () => {
    start(null);
    const saved = account.record('02', { lines: 1, tries: 1 });
    await flush();
    expect(await saved).toBe(true);
    expect(stored()).toEqual({ solves: { '02': { lines: 1, tries: 1 } } });
  });
});

describe('R5.1-1 the sign-in module does not load', () => {
  const slot = () => document.createElement('div');

  it('the account says "error" instead of loading for good; a solve that waited is not saved; "Try again" loads the module again', async () => {
    link = new FakeLink();
    link.person = A;
    account = new Account(window, localKey(window), { known: false });
    let fail = true;
    let loads = 0;
    connectSignIn(account, async () => {
      loads++;
      if (fail) throw new TypeError('Failed to fetch dynamically imported module');
      return { startSignIn: () => link };
    }, slot());
    const waited = account.record('03', { lines: 1, tries: 1 });
    expect(account.state()).toBe('loading');
    expect(await waited).toBe(false);
    expect(account.state()).toBe('error');
    expect(account.signedIn()).toBeNull();
    expect(account.read()).toEqual({});
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    // A solve while it is failing tries the module again first; it fails again.
    expect(await account.record('04', { lines: 1, tries: 1 })).toBe(false);
    expect(loads).toBe(2);
    expect(link.sent).toEqual([]);
    // "Try again": loading, then the person, and their records.
    fail = false;
    account.retry();
    expect(account.state()).toBe('loading');
    await flush();
    expect(loads).toBe(3);
    expect(account.signedIn()).toBe(true);
    expect(account.state()).toBe('ready');
    expect(await account.record('03', { lines: 1, tries: 1 })).toBe(true);
    expect(link.rows.get(A.id)!.has('03')).toBe(true);
    // Once known, a "Try again" of the records does not load the module again.
    account.retry();
    await flush();
    expect(loads).toBe(3);
  });

  it('a solve made while the module fails is saved once the retry it starts brings the module', async () => {
    link = new FakeLink();
    link.person = A;
    account = new Account(window, localKey(window), { known: false });
    let fail = true;
    connectSignIn(account, async () => {
      if (fail) throw new Error('lost');
      return { startSignIn: () => link };
    }, slot());
    await flush();
    expect(account.state()).toBe('error');
    fail = false;
    expect(await account.record('05', { lines: 1, tries: 1 })).toBe(true);
    expect(link.rows.get(A.id)!.has('05')).toBe(true);
  });

  it('a module that loads but does not start is the same failure; a page that knew it was signed out stays signed out', async () => {
    account = new Account(window, localKey(window), { known: false });
    connectSignIn(account, async () => ({
      startSignIn: (): AuthLink => {
        throw new Error('mount failed');
      },
    }), slot());
    await flush();
    expect(account.state()).toBe('error');
    // Signed out from the start (no session in storage): nothing waits for the module.
    const guestOnly = new Account(window, localKey(window), { known: true });
    connectSignIn(guestOnly, async () => {
      throw new Error('lost');
    }, slot());
    await flush();
    expect(guestOnly.state()).toBe('ready');
    expect(guestOnly.signedIn()).toBe(false);
    expect(await guestOnly.record('02', { lines: 1, tries: 1 })).toBe(true);
    expect(stored()).toEqual({ solves: { '02': { lines: 1, tries: 1 } } });
  });
});

describe('S3-1 every delete removes the records still waiting', () => {
  it('"Delete my progress" deletes the account\'s rows and this person\'s claimed records', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 } } } }));
    start(A);
    link.recordAnswer = () => ({ ok: false, invalid: false });
    await flush();
    link.rows.get(A.id)!.set('05', { case_id: '05', lines: 1, tries: 1, solved_at: 'x' });
    await account.deleteProgress();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(account.read()).toEqual({});
    expect(link.rows.get(A.id)!.size).toBe(0);
    // A failure throws, and keeps them.
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 } } } }));
    link.failReads = true;
    await expect(account.deleteProgress()).rejects.toThrow();
    expect(stored().pending.user).toBe(A.id);
  });

  it('"Clear progress on this device" removes the whole key; a deleted account\'s claimed records go', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: { '05': { lines: 1, tries: 1 } }, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 } } } }));
    start(null);
    await flush();
    account.accountDeleted(B.id);
    expect(stored().pending.user).toBe(A.id);
    account.accountDeleted(A.id);
    expect(stored()).toEqual({ solves: { '05': { lines: 1, tries: 1 } } });
    account.clearDevice();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(account.read()).toEqual({});
    await expect(account.deleteProgress()).rejects.toThrow();
    await expect(account.exportFile()).rejects.toThrow();
    expect(await account.adminUsers()).toEqual({ ok: false });
  });
});

describe('AC-35 the route kept for Google\'s return', () => {
  it('is kept before leaving, shown again on the way back to the bare address, and removed once used', () => {
    history.replaceState(null, '', '/#/case/07');
    keepRoute(window);
    expect(sessionStorage.getItem(RETURN_KEY)).toBe('#/case/07');
    history.replaceState(null, '', '/?code=fake');
    takeRoute(window);
    expect(location.hash).toBe('#/case/07');
    expect(location.search).toBe('?code=fake');
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
    // Used once: a later load at the bare address stays home.
    history.replaceState(null, '', '/');
    takeRoute(window);
    expect(location.hash).toBe('');
  });

  it('a page opened with a route of its own keeps it; the home route and odd values are not kept', () => {
    sessionStorage.setItem(RETURN_KEY, '#/case/07');
    history.replaceState(null, '', '/#/cases');
    takeRoute(window);
    expect(location.hash).toBe('#/cases');
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
    history.replaceState(null, '', '/#/');
    keepRoute(window);
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
    sessionStorage.setItem(RETURN_KEY, 'javascript:alert(1)');
    history.replaceState(null, '', '/');
    takeRoute(window);
    expect(location.hash).toBe('');
  });

  it('the hint: a stored session or a return from Google means the person is not known yet', () => {
    expect(sessionHint(window, undefined)).toBe(false);
    expect(sessionHint(window, 'https://auth.hintwise.org')).toBe(false);
    localStorage.setItem('sb-auth-auth-token', '{}');
    expect(sessionHint(window, 'https://auth.hintwise.org')).toBe(true);
    expect(sessionHint(window, 'not a url')).toBe(false);
    localStorage.clear();
    history.replaceState(null, '', '/?code=x');
    expect(sessionHint(window, 'https://auth.hintwise.org')).toBe(true);
  });
});

describe('the presses the template gives no callback for', () => {
  it('"Sign out" runs the clean-up before the panel\'s own handler; "Sign in with Google" keeps the route', async () => {
    start(A);
    await flush();
    const slot = document.createElement('div');
    const order: string[] = [];
    const out = document.createElement('button');
    out.className = 'hw-signin-button hw-signin-signout';
    out.addEventListener('click', () => order.push('panel'));
    const google = document.createElement('button');
    google.className = 'hw-signin-google';
    google.append(document.createElement('span'));
    slot.append(out, google);
    const spy = vi.spyOn(account, 'signOutPressed').mockImplementation(() => void order.push('clean-up'));
    const stop = watchPresses(slot, account, window);
    out.click();
    expect(order).toEqual(['clean-up', 'panel']);
    history.replaceState(null, '', '/#/p/abc');
    (google.firstChild as HTMLElement).click();
    expect(sessionStorage.getItem(RETURN_KEY)).toBe('#/p/abc');
    // Signed out, a press of "Sign out" (none is drawn) does nothing.
    link.emit(null);
    out.click();
    expect(spy).toHaveBeenCalledTimes(1);
    stop();
    link.emit(A);
    out.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('R5.3-3 a refused Google sign-in, and a kept route that could go stale', () => {
  it('(a) back with the error in the query and after the #: the kept route is shown, and the error is taken out of the address', () => {
    sessionStorage.setItem(RETURN_KEY, '#/case/07');
    history.replaceState(null, '', '/?error=access_denied&error_code=bad_oauth_callback&error_description=denied#error=access_denied&error_code=bad_oauth_callback&error_description=denied');
    takeRoute(window);
    expect(location.search).toBe('');
    expect(location.hash).toBe('#/case/07');
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
  });

  it('(a) other forms: no kept route goes home; the error in the query only; a code the library still needs is left', () => {
    history.replaceState(null, '', '/#error=access_denied&error_description=denied');
    takeRoute(window);
    expect(location.hash).toBe('');
    expect(location.href).toBe(`${location.origin}/`);
    history.replaceState(null, '', '/?error=access_denied#/cases');
    takeRoute(window);
    expect(`${location.search}${location.hash}`).toBe('#/cases');
    sessionStorage.setItem(RETURN_KEY, '#/make');
    history.replaceState(null, '', '/?code=fake&error_description=x');
    takeRoute(window);
    expect(`${location.search}${location.hash}`).toBe('?code=fake#/make');
  });

  it('(a) the nearest case: an address with nothing of the service is left as it was', () => {
    const replace = vi.spyOn(history, 'replaceState');
    history.replaceState(null, '', '/#/case/03');
    replace.mockClear();
    takeRoute(window);
    expect(replace).not.toHaveBeenCalled();
    expect(location.hash).toBe('#/case/03');
  });

  it('(b) a press from the home page removes an older kept route; a page restored from the back-forward cache removes it', () => {
    history.replaceState(null, '', '/#/case/07');
    keepRoute(window);
    history.replaceState(null, '', '/#/');
    keepRoute(window);
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
    history.replaceState(null, '', '/#/case/07');
    keepRoute(window);
    const off = forgetRouteOnReturn(window);
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    expect(sessionStorage.getItem(RETURN_KEY)).toBe('#/case/07');
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(sessionStorage.getItem(RETURN_KEY)).toBeNull();
    off();
    keepRoute(window);
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    expect(sessionStorage.getItem(RETURN_KEY)).toBe('#/case/07');
  });
});

describe('R5.3-6 a merge does not send records another person claimed in the key meanwhile', () => {
  it('another tab\'s person claims the waiting records during A\'s merge: A\'s send stops, and none of them goes with A\'s token', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '01': { lines: 1, tries: 1 }, '02': { lines: 1, tries: 1 } } } }));
    let release!: () => void;
    start(A);
    link.hold = new Promise((r) => (release = r));
    await flush();
    expect(link.sent.map((x) => x.id)).toEqual(['01']);
    // Another tab: B signed in there and claimed this browser's cases.
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: B.id, solves: { '02': { lines: 1, tries: 1 }, '05': { lines: 2, tries: 1 } } } }));
    release();
    await flush();
    expect(link.sent.map((x) => `${x.user}:${x.id}`)).toEqual([`${A.id}:01`]);
    expect(stored().pending.user).toBe(B.id);
  });
});

describe('R5.3-1 two tabs: each request goes with the token of the person it is for', () => {
  // Another tab's sign-in reaches this one as a change of the stored session and as the library's broadcast, in either
  // order. The fake keeps them apart: `announce` is the broadcast alone, `store` the storage alone.
  const row = (id: string) => ({ case_id: id, lines: 1, tries: 1, solved_at: 'x' });

  it('B is announced while this tab\'s storage is still empty: B\'s records once the storage shows B, not "Could not load your progress."', async () => {
    start(null);
    await flush();
    link.rows.set(B.id, new Map([['01', row('01')]]));
    link.announce(B);
    await flush();
    // The requests wait for the storage to show B's session (R5.F-1, D-102): nothing has gone yet, and nothing failed.
    expect(account.state()).toBe('loading');
    expect(link.touches).toEqual([]);
    // The storage catches up.
    link.store(B);
    await flush();
    expect(account.state()).toBe('ready');
    expect(Object.keys(account.read())).toEqual(['01']);
    expect(link.touches).toEqual([B.id]);
    // The same person again: nothing more is asked.
    link.announce(B);
    await flush();
    expect(link.touches).toEqual([B.id]);
  });

  it('B is announced while the storage still holds A: none of A\'s rows is shown as B\'s, and touch_person runs as B', async () => {
    start(A);
    link.rows.set(A.id, new Map([['20', row('20')], ['21', row('21')], ['22', row('22')]]));
    link.rows.set(B.id, new Map([['01', row('01')]]));
    await flush();
    expect(Object.keys(account.read())).toEqual(['20', '21', '22']);
    link.announce(B);
    await flush();
    expect(account.currentPerson()).toEqual(B);
    expect(Object.keys(account.read())).toEqual(['01']);
    expect(link.touches).toEqual([A.id, B.id]);
    expect(link.rows.get(B.id)?.has('20')).toBe(false);
  });

  it('the storage alone changes to B during A\'s held merge: every claimed record is written to A, none to B', async () => {
    guest({ '01': { lines: 1, tries: 1 }, '02': { lines: 2, tries: 2 }, '03': { lines: 3, tries: 3 } });
    start(A);
    await flush();
    let release!: () => void;
    link.hold = new Promise((r) => (release = r));
    account.answer(true);
    await flush();
    expect(link.sent.map((s) => [s.user, s.id])).toEqual([[A.id, '01']]);
    // Another tab stores B's session; its broadcast has not arrived here.
    link.store(B);
    release();
    link.hold = null;
    await flush();
    expect(link.sent.map((s) => [s.user, s.id])).toEqual([
      [A.id, '01'],
      [A.id, '02'],
      [A.id, '03'],
    ]);
    expect([...(link.rows.get(A.id)?.keys() ?? [])]).toEqual(['01', '02', '03']);
    expect(link.rows.get(B.id)?.size ?? 0).toBe(0);
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    // Then the broadcast: B sees only B's (empty) account.
    link.announce(B);
    await flush();
    expect(account.read()).toEqual({});
  });

  it('a request for a person this tab has no session for is not sent: the export and the admin list fail honestly', async () => {
    start(A);
    await flush();
    link.admins.add(A.id);
    // The storage names B and the last event named A, then the event's session is gone (a sign-out it never heard of
    // in full): with neither naming A, nothing goes as anybody.
    link.store(B);
    link.tokens.carry(null);
    await expect(account.exportFile()).rejects.toThrow();
    await expect(account.adminUsers()).rejects.toThrow();
    expect(await account.record('07', { lines: 1, tries: 1 })).toBe(false);
    expect(link.sent.map((s) => s.user)).toEqual(['nobody']);
    expect(link.rows.get(B.id)?.size ?? 0).toBe(0);
  });
});

describe('R5.F-1: after "Sign out", a page told of the person again does not read or write their account', () => {
  const row = (id: string) => ({ case_id: id, lines: 1, tries: 1, solved_at: 'x' });

  it('signed out here, then a tab that was loading announces A again, with A\'s session and none in storage: nothing goes as A', async () => {
    start(A);
    link.rows.set(A.id, new Map([['20', row('20')], ['21', row('21')], ['22', row('22')]]));
    await flush();
    expect(Object.keys(account.read())).toEqual(['20', '21', '22']);
    // "Sign out" in this tab: the storage is emptied, then the library says so.
    link.emit(null);
    await flush();
    const touches = link.touches.length;
    // The loading tab's start-up message, after the sign-out.
    link.announce(A);
    await flush();
    expect(account.state()).toBe('loading');
    link.catchUpEnds();
    await flush();
    expect(account.state()).toBe('error');
    expect(account.read()).toEqual({});
    expect(link.touches.slice(touches)).toEqual(['nobody']);
    // "Download my progress" and a solve: nothing of A's is read or written.
    const file = account.exportFile();
    const saved = account.record('07', { lines: 1, tries: 1 });
    await flush();
    link.catchUpEnds();
    await expect(file).rejects.toThrow();
    expect(await saved).toBe(false);
    expect(link.sent.map((s) => s.user)).toEqual(['nobody']);
    expect([...(link.rows.get(A.id)?.keys() ?? [])]).toEqual(['20', '21', '22']);
  });

  it('another form, the tab that was loading: the storage emptied by a "Sign out" it did not hear of; nothing goes as A', async () => {
    start(A);
    link.rows.set(A.id, new Map([['20', row('20')]]));
    await flush();
    link.store(null);
    const file = account.exportFile();
    await flush();
    link.catchUpEnds();
    await expect(file).rejects.toThrow();
  });

  it('the nearest case: A signs in again, and the storage shows it after the broadcast; A\'s account as before', async () => {
    start(A);
    link.rows.set(A.id, new Map([['20', row('20')]]));
    await flush();
    link.emit(null);
    await flush();
    link.announce(A);
    await flush();
    link.store(A);
    await flush();
    expect(account.state()).toBe('ready');
    expect(Object.keys(account.read())).toEqual(['20']);
    expect(link.touches.slice(-1)).toEqual([A.id]);
    expect(link.lookedAgain).toBeGreaterThan(0);
  });
});

describe('R5.3-2 "Sign out" pressed in another tab during this tab\'s merge', () => {
  /** The key as tab 1 sees it: the shared storage, but read through a view that shows another tab's writes only at `sync`. */
  function laggingKey(): LocalKey & { sync(): void } {
    const ids = new Set(CASES.map((c) => c.id));
    let view: string | null = localStorage.getItem(PROGRESS_KEY);
    const read = (): StoredKey => parseKey(view, ids);
    return {
      read,
      update(change) {
        const now = read();
        const next = change(now);
        if (next !== now) {
          view = serialiseKey(next);
          if (view === null) localStorage.removeItem(PROGRESS_KEY);
          else localStorage.setItem(PROGRESS_KEY, view);
        }
        return next;
      },
      clear() {
        view = null;
        localStorage.removeItem(PROGRESS_KEY);
      },
      subscribe: () => () => undefined,
      sync() {
        view = localStorage.getItem(PROGRESS_KEY);
      },
    };
  }
  /** Two tabs' `Tabs`: what tab 2 posts waits until the test delivers it to tab 1. */
  function tabPair() {
    const heard: ((user: string) => void)[] = [];
    const queue: string[] = [];
    const tab1: Tabs = { signedOut: () => undefined, onSignedOut: (l) => (heard.push(l), () => undefined) };
    const tab2: Tabs = { signedOut: (user) => void queue.push(user), onSignedOut: () => () => undefined };
    const deliver = () => {
      for (const user of queue.splice(0)) for (const l of heard) l(user);
    };
    return { tab1, tab2, deliver, queue };
  }
  const three = { '01': { lines: 1, tries: 1 }, '02': { lines: 2, tries: 2 }, '03': { lines: 3, tries: 3 } };

  /** Tab 1 merges A's three records, the first held; tab 2's view is the storage itself. */
  async function twoTabs() {
    guest(three);
    const tabs = tabPair();
    link = new FakeLink();
    link.person = A;
    const key1 = laggingKey();
    const tab1 = new Account(window, key1, { known: false, tabs: tabs.tab1 });
    const tab2 = new Account(window, localKey(window), { known: false, tabs: tabs.tab2 });
    tab1.attach(link);
    tab2.attach(link);
    await flush();
    let release1!: () => void;
    link.hold = new Promise((r) => (release1 = r));
    tab1.answer(true);
    await flush();
    expect(link.sent.map((s) => s.id)).toEqual(['01']);
    // The next record waits too, so the test decides when the merge stops.
    let release2!: () => void;
    const second = new Promise<void>((r) => (release2 = r));
    // Tab 2's press removes A's unsaved records from the storage; tab 1's view does not show it yet.
    tab2.signOutPressed();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    return { tabs, key1, tab1, release1: () => ((link.hold = second), release1()), release2 };
  }

  it('heard after the merge wrote them back from its old view: they go again', async () => {
    const t = await twoTabs();
    t.release1();
    await flush();
    // The merge's write from its old view put A's two unsaved records back (what R5.3-2 saw).
    expect(stored()?.pending?.user).toBe(A.id);
    t.tabs.deliver();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    // The library's sign-out reaches both tabs; the second record's answer is dropped.
    link.emit(null);
    t.release2();
    await flush();
    t.key1.sync();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(link.sent.map((s) => s.id)).toEqual(['01', '02']);
  });

  it('heard before the held answer comes back: the merge writes nothing back and sends nothing more', async () => {
    const t = await twoTabs();
    t.tabs.deliver();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    t.release1();
    t.release2();
    await flush();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(link.sent.map((s) => s.id)).toEqual(['01']);
  });

  it('the nearest case: a sign-out without a press (a session that ended) keeps the unsaved records for A\'s return', async () => {
    guest(three);
    const tabs = tabPair();
    link = new FakeLink();
    link.person = A;
    const tab1 = new Account(window, localKey(window), { known: false, tabs: tabs.tab1 });
    tab1.attach(link);
    await flush();
    link.recordAnswer = () => ({ ok: false, invalid: false });
    tab1.answer(true);
    await flush();
    link.emit(null);
    tabs.deliver();
    expect(stored().pending).toEqual({ user: A.id, solves: three });
  });

  it('another form: a press for another person leaves A\'s unsaved records alone', async () => {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: three } }));
    const tabs = tabPair();
    new Account(window, localKey(window), { known: true, tabs: tabs.tab1 });
    tabs.queue.push(B.id);
    tabs.deliver();
    expect(stored().pending).toEqual({ user: A.id, solves: three });
    tabs.queue.push(A.id);
    tabs.deliver();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('browserTabs: a press in one tab is heard in the other over the app\'s channel; with no channel, nothing is told', async () => {
    class Channel extends BroadcastChannel {
      constructor(name: string) {
        super(name);
        (this as unknown as { unref?: () => void }).unref?.();
      }
    }
    const win = { BroadcastChannel: Channel } as unknown as Window;
    const one = browserTabs(win);
    const two = browserTabs(win);
    const heard: string[] = [];
    const stop = two.onSignedOut((u) => heard.push(u));
    one.onSignedOut((u) => heard.push(`self:${u}`));
    one.signedOut(A.id);
    await vi.waitFor(() => expect(heard).toEqual([A.id]));
    stop();
    const none = browserTabs({} as Window);
    none.signedOut(A.id);
    expect(none.onSignedOut(() => heard.push('x'))).toBeTypeOf('function');
    // A message of another shape is not a press.
    const raw = new Channel('nobody-said-that.tabs');
    raw.postMessage({ other: 1 });
    raw.postMessage({ signedOut: B.id, at: Date.now() });
    await vi.waitFor(() => expect(heard).toEqual([A.id, `self:${B.id}`]));
    raw.close();
  });

  it('R5.F-3: a press heard late is ignored, so records the same person claimed since stay; one heard in time removes them', async () => {
    class Channel extends BroadcastChannel {
      constructor(name: string) {
        super(name);
        (this as unknown as { unref?: () => void }).unref?.();
      }
    }
    const win = { BroadcastChannel: Channel } as unknown as Window;
    let clock = 1_000_000;
    const tabs = browserTabs(win, () => clock);
    new Account(window, localKey(window), { known: true, tabs });
    const other = new Channel('nobody-said-that.tabs');
    const claimed = () => localStorage.setItem(PROGRESS_KEY, JSON.stringify({ solves: {}, pending: { user: A.id, solves: { '03': { lines: 2, tries: 1 } } } }));
    const heard = () =>
      new Promise<void>((r) => {
        const stop = tabs.onSignedOut(() => (stop(), r()));
      });
    // An ignored message reaches no listener. A press for B in time, sent after it from the same tab, is heard after it.
    const quiet = async () => {
      const marker = heard();
      other.postMessage({ signedOut: B.id, at: clock });
      await marker;
    };
    // The case named: the press was 3.001 seconds ago; A has signed in again since and said "Yes".
    claimed();
    other.postMessage({ signedOut: A.id, at: clock - TABS_LATE_MS - 1 });
    await quiet();
    expect(stored().pending.user).toBe(A.id);
    // Other forms: no time, a time that is not a number, a time ahead of this tab's clock by more than the limit.
    other.postMessage({ signedOut: A.id });
    other.postMessage({ signedOut: A.id, at: String(clock) });
    other.postMessage({ signedOut: A.id, at: clock + TABS_LATE_MS + 1 });
    await quiet();
    expect(stored().pending.user).toBe(A.id);
    // The nearest case: heard in time (at the limit), the records go.
    const once = heard();
    clock += 10;
    other.postMessage({ signedOut: A.id, at: clock - TABS_LATE_MS });
    await once;
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    // The press carries its time.
    const sent = new Promise<unknown>((r) => (other.onmessage = (e) => r(e.data)));
    tabs.signedOut(A.id);
    expect(await sent).toEqual({ signedOut: A.id, at: clock });
    other.close();
  });

  it('the press in this tab tells the other tabs, with the person who was signed in; a press signed out tells nobody', async () => {
    const posted: string[] = [];
    const tabs: Tabs = { signedOut: (u) => void posted.push(u), onSignedOut: () => () => undefined };
    link = new FakeLink();
    link.person = A;
    const tab = new Account(window, localKey(window), { known: false, tabs });
    tab.attach(link);
    await flush();
    tab.signOutPressed();
    link.emit(null);
    tab.signOutPressed();
    expect(posted).toEqual([A.id]);
  });
});
