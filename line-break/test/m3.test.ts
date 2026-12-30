// @vitest-environment jsdom
/**
 * Milestone 3 in the page (jsdom): sign-in at the right of the top bar with a fake auth client (AC-48), progress
 * saved to the account and merged (AC-49), a change of person (AC-50), the return after a sign-in that left the page
 * (AC-51), a save that fails (AC-52), `#/me` and About (AC-53), and `#/admin` (AC-54). The account is
 * test/helpers/account.ts's fake; test/account-api.test.ts runs the real calls against 0001.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';
import { all, clickWord, control, FakeApi, FakeStorage, flush, go, mount, word, type Page } from './helpers/page';
import { FakeServer } from './helpers/account';
import { emptyProgress, withLevelState, withSetting, type Progress } from '../src/core/progress';
import { hrefOf, parseRoute } from '../src/core/router';
import { levelById, solutionOf } from '../src/levels';
import { PENDING_KEY } from '../src/lib/cloud';
import { localDevice, DEVICE_KEY } from '../src/lib/device';
import { localStore, personKey, STORAGE_KEY } from '../src/lib/store';
import { RETURN_KEY, openReturnRoute, rememberRoute } from '../src/lib/return-route';
import { EMAIL_CODE_TEXT, GOOGLE_BUTTON_TEXT, type AuthClient } from '../src/lib/auth';
import { PREVIEW_SIGN_IN, previewAuthClient, previewSendLink } from '../src/lib/preview';
import { makeCtx, NOT_SAVED } from '../src/ui/app';
import { ME_TEXT, deletedText, exportFile, io, EXPORT_FILE } from '../src/ui/me';
import { NOBODY, ADMIN_FAILED, utcText } from '../src/ui/admin';
import { STORED } from '../src/ui/about';
import { personOf, startApp, type Started } from '../src/ui/start';
import { deleteAccountControl } from '../src/lib/account';

const A = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
const B = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
const L1 = levelById('w1-01')!;
const L2 = levelById('w1-02')!;
const S1 = solutionOf(L1);
const S2 = solutionOf(L2);

let page: Page | null = null;
let started: Started | null = null;
afterEach(() => {
  page?.app.destroy();
  page = null;
  started?.stop();
  started = null;
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

/** A page with a fake account; `who` is whoever the page has signed in (as a token would say). */
function signedPage(hash = '#/', storage = new FakeStorage(), server = new FakeServer()) {
  let ids = 0;
  const device = localDevice(() => storage as unknown as Storage, () => (ids++).toString(16).padStart(32, '0'));
  const p = mount(hash, storage, new FakeApi(), device, {
    account: server.as(() => p.ctx.cloud.person()?.id ?? null),
    accountControl: () => document.createElement('details'),
  });
  page = p;
  return { page: p, server, storage };
}

const stored = (storage: FakeStorage, key: string): Progress | null => JSON.parse(storage.map.get(key) ?? 'null');
const setOptimal = (p: Progress, level = L1) => withSetting(p, level, solutionOf(level).optimum.answer, solutionOf(level).optimum.total, 5);
const setGreedy = (p: Progress, level = L1) => withSetting(p, level, solutionOf(level).greedyAnswer, solutionOf(level).greedyTotal, 3);
const markOf = (id: string) => document.querySelector(`a[href="#/level/${id}"] .mark, a[href="#/level/${id}"] .unplayed`)?.textContent?.trim();

/** Sets the level open on the page to `answer` with clicks, then "Set it". */
function solveOnPage(answer: readonly number[]) {
  for (const k of answer) clickWord(k - 1);
  control('Set it').click();
}

describe('AC-29: the routes of milestone 3', () => {
  it('parses #/me and #/admin and writes their links', () => {
    expect(parseRoute('#/me')).toEqual({ name: 'me' });
    expect(parseRoute('#/admin')).toEqual({ name: 'admin' });
    expect(parseRoute('#/me/')).toEqual({ name: 'notfound' });
    expect(hrefOf({ name: 'me' })).toBe('#/me');
    expect(hrefOf({ name: 'admin' })).toBe('#/admin');
    expect(hrefOf({ name: 'notfound' })).toBe('#/');
  });
  it('links #/me from the home screen, and never #/admin', () => {
    const { page: p } = signedPage('#/');
    p.ctx.cloud.setPerson(null);
    expect(control('Your progress and your data').getAttribute('href')).toBe('#/me');
    for (const hash of ['#/', '#/me', '#/about', '#/level/w1-01']) {
      go(hash);
      expect(all('a[href="#/admin"]')).toHaveLength(0);
    }
    go('#/me');
    expect(document.title).toBe('Your progress · Line Break');
  });
});

describe('AC-48: the touch_person call', () => {
  it('is made once per page load with a session and again when a sign-in completes, never for a repeated event', async () => {
    const { page: p, server } = signedPage();
    p.ctx.cloud.setPerson(A);
    p.ctx.cloud.setPerson(A);
    p.ctx.cloud.setPerson({ ...A });
    await flush();
    expect(server.touches).toEqual([A.id]);
    p.ctx.cloud.setPerson(null);
    p.ctx.cloud.setPerson(A);
    await flush();
    expect(server.touches).toEqual([A.id, A.id]);
  });
  it('changes nothing on the page when it fails', async () => {
    const { page: p, server } = signedPage('#/');
    server.fail.add('touch');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.calls).toContain('touch');
    expect(document.querySelector('.sync-note')?.textContent).toBe('');
    expect(document.querySelector('h1')?.textContent).toBe('Line Break');
  });
});

describe('AC-49: progress made signed out is saved to the account', () => {
  it('merges the better score per level, empties the signed-out copy and shows the merged marks; a second device shows the same', async () => {
    const server = new FakeServer();
    server.rows.set(A.id, new Map([['w1-02', { level_id: 'w1-02', level_key: L2.key, answer: S2.optimum.answer, moves: 9 }], ['w1-01', { level_id: 'w1-01', level_key: L1.key, answer: S1.greedyAnswer, moves: 4 }]]));
    const { page: p, storage } = signedPage('#/', new FakeStorage(), server);
    p.ctx.cloud.setPerson(null);
    p.ctx.update((q) => setGreedy(setOptimal(q, L1), L2));
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
    expect(stored(storage, personKey(A.id))?.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(stored(storage, personKey(A.id))?.levels['w1-02'].best?.answer).toEqual(S2.optimum.answer);
    expect(server.rowsOf(A.id).find((r) => r.level_id === 'w1-01')).toEqual({ level_id: 'w1-01', level_key: L1.key, answer: S1.optimum.answer, moves: 5 });
    // Only the level the account had worse was written.
    expect(server.saves.map((s) => s.rows.map((r) => r.level_id))).toEqual([['w1-01']]);
    expect(markOf('w1-01')).toBe(`★ Optimal · best ${S1.optimum.total}`);
    expect(markOf('w1-02')).toBe(`★ Optimal · best ${S2.optimum.total}`);
    p.app.destroy();

    // A second device, the same account.
    const other = signedPage('#/', new FakeStorage(), server);
    other.page.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(markOf('w1-01')).toBe(`★ Optimal · best ${S1.optimum.total}`);
    expect(markOf('w1-02')).toBe(`★ Optimal · best ${S2.optimum.total}`);
  });
  it('treats a row under an old key as AC-14 does', async () => {
    const server = new FakeServer();
    server.rows.set(A.id, new Map([['w1-01', { level_id: 'w1-01', level_key: 'w1-01.00000000', answer: [S1.optimum.answer[S1.optimum.answer.length - 1]], moves: 1 }]]));
    const { page: p } = signedPage('#/', new FakeStorage(), server);
    p.ctx.cloud.setPerson(null);
    p.ctx.update((q) => setGreedy(q));
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.rowsOf(A.id)[0].level_key).toBe(L1.key);
    expect(markOf('w1-01')).toMatch(/best/);
  });
  it('saves each solve signed in to the account', async () => {
    const { page: p, server } = signedPage('#/level/w1-01');
    p.ctx.cloud.setPerson(A);
    await flush();
    solveOnPage(S1.optimum.answer);
    await flush();
    await flush();
    expect(server.rowsOf(A.id)).toEqual([{ level_id: 'w1-01', level_key: L1.key, answer: S1.optimum.answer, moves: S1.optimum.answer.length }]);
  });
});

describe('AC-50: a change of person on one device', () => {
  it('shows none of A’s progress to the signed-out visitor and writes none of it to B’s account, Undo included', async () => {
    const { page: p, server, storage } = signedPage('#/level/w1-02');
    p.ctx.cloud.setPerson(A);
    p.ctx.update((q) => setOptimal(q, L1));
    await p.ctx.cloud.sync();
    // A places two breaks on w1-02: the undo history holds A's steps.
    clickWord(2);
    clickWord(5);
    expect(control('Undo').hasAttribute('disabled')).toBe(false);
    expect(server.rowsOf(A.id)).toHaveLength(1);

    p.ctx.cloud.setPerson(null);
    expect(storage.map.has(personKey(A.id))).toBe(false);
    expect([...storage.map.keys()].filter((k) => k.startsWith('line-break:progress:'))).toEqual([]);
    // The signed-out copy holds only what the visitor's own opening of the level wrote: none of A's.
    expect(stored(storage, STORAGE_KEY)?.levels['w1-01']).toBeUndefined();
    expect(stored(storage, STORAGE_KEY)?.levels['w1-02']?.breaks ?? []).toEqual([]);
    expect(all('.play .editor .row').length).toBeGreaterThan(0);
    expect(word(2).closest('.row')).toBe(word(5).closest('.row'));
    expect(control('Undo').getAttribute('aria-disabled') === 'true' || control('Undo').hasAttribute('disabled')).toBe(true);
    control('Undo').click();
    expect(word(2).closest('.row')).toBe(word(5).closest('.row'));
    go('#/');
    expect(markOf('w1-01')).toBe('Not set yet');

    p.ctx.cloud.setPerson(B);
    await flush();
    await flush();
    expect(markOf('w1-01')).toBe('Not set yet');
    expect(server.rowsOf(B.id)).toEqual([]);
    expect(server.saves.filter((s) => s.userId === B.id)).toEqual([]);
  });
  it('drops a save of A’s that was still out, or waiting, when B signs in', async () => {
    const { page: p, server, storage } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    // A save that failed is waiting with A's id.
    server.fail.add('save');
    p.ctx.update((q) => setOptimal(q, L1));
    await p.ctx.cloud.sync();
    expect(JSON.parse(storage.map.get(PENDING_KEY) ?? 'null')).toEqual({ userId: A.id, levels: ['w1-01'] });
    server.fail.delete('save');
    // A second solve whose read is held when A signs out.
    server.hold.add('load');
    p.ctx.update((q) => setOptimal(q, L2));
    const out = p.ctx.cloud.sync();
    p.ctx.cloud.setPerson(null);
    expect(storage.map.has(PENDING_KEY)).toBe(false);
    server.hold.delete('load');
    p.ctx.cloud.setPerson(B);
    server.release();
    await out;
    await flush();
    await flush();
    expect(server.rowsOf(B.id)).toEqual([]);
    expect(server.rowsOf(A.id)).toEqual([]);
    expect(server.saves.every((s) => s.userId !== B.id || s.rows.length === 0)).toBe(true);
    expect(document.querySelector('.sync-note')?.textContent).toBe('');
  });
  it('clears nothing on a repeated sign-in event for the same person', async () => {
    const { page: p, storage } = signedPage('#/level/w1-02');
    p.ctx.cloud.setPerson(A);
    await flush();
    clickWord(2);
    const before = storage.map.get(personKey(A.id));
    const deviceBefore = storage.map.get(DEVICE_KEY);
    expect(p.ctx.cloud.setPerson({ ...A })).toBe(false);
    expect(storage.map.get(personKey(A.id))).toBe(before);
    expect(storage.map.get(DEVICE_KEY)).toBe(deviceBefore);
    expect(control('Undo').hasAttribute('disabled')).toBe(false);
  });
  it('renews the device id when a person signs out, so the next visitor posts under new hashes (R1b.1-3)', async () => {
    const { page: p, storage } = signedPage('#/');
    p.ctx.device.id();
    const first = storage.map.get(DEVICE_KEY);
    p.ctx.cloud.setPerson(A);
    expect(storage.map.get(DEVICE_KEY)).toBe(first);
    p.ctx.cloud.setPerson(null);
    expect(storage.map.get(DEVICE_KEY)).not.toBe(first);
  });
  it('follows another tab’s change to the person’s own copy, and not to the signed-out copy', async () => {
    const { page: p, storage } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    storage.map.set(personKey(A.id), JSON.stringify(setOptimal(emptyProgress())));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    expect(markOf('w1-01')).toBe('Not set yet');
    window.dispatchEvent(new StorageEvent('storage', { key: personKey(A.id) }));
    expect(markOf('w1-01')).toMatch(/Optimal/);
  });
});

describe('R3.1-1: "Delete my data" stays deleted', () => {
  /** A second device of the same person: its own storage, the same account, not drawn. */
  function device(server: FakeServer, storage = new FakeStorage()) {
    const store = () => storage as unknown as Storage;
    const ctx: ReturnType<typeof makeCtx> = makeCtx(localStore(store), { storage: store, device: localDevice(store, () => 'e'.repeat(32)), account: server.as(() => ctx.cloud.person()?.id ?? null) });
    return { ctx, storage };
  }
  it('RC.1-1: the delete has no default person; it goes only for the person passed, and only while they are signed in', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const cloud = one.page.ctx.cloud;
    // Called with no person (as a caller written against the old default would), it sends nothing, though A is in.
    await expect((cloud.deleteData as unknown as () => Promise<unknown>).call(cloud)).rejects.toThrow('not signed in');
    // The person of a screen that is no longer the one signed in: nothing is sent either.
    await expect(cloud.deleteData(B)).rejects.toThrow('the person changed');
    expect(server.calls).not.toContain('delete');
    expect(server.rowsOf(A.id)).toHaveLength(1);
    // The nearest case: the person signed in, passed, is deleted.
    expect(await cloud.deleteData(cloud.person())).toEqual({ progress: 1, rules: 0, classes: 0 });
    expect(server.rowsOf(A.id)).toEqual([]);
  });

  it('another signed-in browser does not write the deleted rows back, and later solves on either device still reach the account', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(setOptimal(q, L1), L2));
    await one.page.ctx.cloud.sync();
    expect(server.rowsOf(A.id)).toHaveLength(2);
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(Object.keys(two.ctx.progress().levels).sort()).toEqual(['w1-01', 'w1-02']);
    expect(await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person())).toEqual({ progress: 2, rules: 0, classes: 0 });
    expect(server.rowsOf(A.id)).toEqual([]);
    // Device 2 loads again (a new page on the same storage): nothing is written back, and its copy drops the bests.
    const again = device(server, two.storage);
    again.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.rowsOf(A.id)).toEqual([]);
    expect(Object.values(again.ctx.progress().levels).filter((l) => l.best)).toEqual([]);
    // A level solved on device 2 after the delete is written.
    again.ctx.update((q) => setGreedy(q, L2));
    await again.ctx.cloud.sync();
    expect(server.rowsOf(A.id).map((r) => r.level_id)).toEqual(['w1-02']);
    // Device 1 solves w1-01 again, worse than device 2 once had: device 2 takes the new row.
    one.page.ctx.update((q) => setGreedy(q, L1));
    await one.page.ctx.cloud.sync();
    const third = device(server, two.storage);
    third.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(third.ctx.progress().levels['w1-01'].best?.answer).toEqual(S1.greedyAnswer);
    expect(server.rowsOf(A.id).find((r) => r.level_id === 'w1-01')?.answer).toEqual(S1.greedyAnswer);
  });
  for (const again of ['the same answer', 'a worse answer'] as const) {
    it(`a level solved again with ${again} on a device that still holds the deleted, marked best reaches the account (R3.2-1)`, async () => {
      const server = new FakeServer();
      const one = signedPage('#/', new FakeStorage(), server);
      one.page.ctx.cloud.setPerson(A);
      one.page.ctx.update((q) => setOptimal(q, L1));
      await one.page.ctx.cloud.sync();
      const two = device(server);
      two.ctx.cloud.setPerson(A);
      await flush();
      await flush();
      expect(two.ctx.progress().levels['w1-01'].saved).toBeTruthy();
      await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person());
      // Device 2, not reloaded, sets w1-01 again; the solve's own sync follows.
      two.ctx.update((q) => (again === 'the same answer' ? setOptimal(q, L1) : setGreedy(q, L1)));
      two.ctx.afterSolve('w1-01');
      await flush();
      await flush();
      const want = again === 'the same answer' ? S1.optimum.answer : S1.greedyAnswer;
      expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([want]);
      expect(two.ctx.progress().levels['w1-01'].best?.answer).toEqual(want);
      expect(two.ctx.progress().levels['w1-01'].latest).toBeUndefined();
    });
  }
  it('a better solve made after the delete wins over a worse row set elsewhere since (R3.3-2 a, P6)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person());
    one.page.ctx.update((q) => setGreedy(q, L1));
    await one.page.ctx.cloud.sync();
    expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([S1.greedyAnswer]);
    // Device 2, not reloaded, sets the optimum again: it beats the account's greedy row.
    two.ctx.update((q) => setOptimal(q, L1));
    two.ctx.afterSolve('w1-01');
    await flush();
    await flush();
    expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([S1.optimum.answer]);
    expect(two.ctx.progress().levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
  });
  it('of two solves made offline after the delete, the better one reaches the account (R3.3-2 b, P5)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person());
    server.fail.add('load');
    two.ctx.update((q) => setOptimal(q, L1));
    await two.ctx.cloud.sync();
    two.ctx.update((q) => setGreedy(q, L1));
    await two.ctx.cloud.sync();
    expect(two.ctx.cloud.status()).toBe('failed');
    server.fail.delete('load');
    await two.ctx.cloud.sync();
    expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([S1.optimum.answer]);
  });
  it('a re-solve with no delete writes nothing and clears the latest setting (R3.2-1)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const saves = server.saves.length;
    one.page.ctx.update((q) => setGreedy(q, L1));
    expect(one.page.ctx.progress().levels['w1-01'].latest?.answer).toEqual(S1.greedyAnswer);
    await one.page.ctx.cloud.sync();
    expect(server.saves.length).toBe(saves);
    expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([S1.optimum.answer]);
    expect(one.page.ctx.progress().levels['w1-01'].latest).toBeUndefined();
  });
  it('the device that wrote a best marks it, so a delete from another browser is not written back by it (R3.2-5, M7)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    await two.ctx.cloud.deleteData(two.ctx.cloud.person());
    await one.page.ctx.cloud.sync();
    expect(server.rowsOf(A.id)).toEqual([]);
  });
  it('a sign-in on a browser whose session ended without a sign-out keeps the marks, so a delete made meanwhile is not written back (R3.2-5, M8)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    // Device 2's session ends without a sign-out: a later page there knows nobody, and Ann's copy stays.
    const later = device(server, two.storage);
    later.ctx.cloud.setPerson(null);
    later.ctx.update((q) => withLevelState(setGreedy(q, L1), L1, { breaks: [4], moves: 1, history: [] }));
    await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person());
    later.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.rowsOf(A.id)).toEqual([]);
  });
  it('a sign-in on a browser whose session ended without a sign-out keeps the latest setting beside the mark, so it is written after a delete elsewhere (R3.3-4)', async () => {
    const server = new FakeServer();
    const one = signedPage('#/', new FakeStorage(), server);
    one.page.ctx.cloud.setPerson(A);
    one.page.ctx.update((q) => setOptimal(q, L1));
    await one.page.ctx.cloud.sync();
    const two = device(server);
    two.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    // Device 2 sets w1-01 again (a tie beside the marked best), and its session ends before that is synced.
    two.ctx.update((q) => setOptimal(q, L1));
    expect(two.ctx.progress().levels['w1-01'].latest).toBeTruthy();
    const later = device(server, two.storage);
    later.ctx.cloud.setPerson(null);
    // Signed out, the same level is played on that browser.
    later.ctx.update((q) => withLevelState(setGreedy(q, L1), L1, { breaks: [4], moves: 1, history: [] }));
    await one.page.ctx.cloud.deleteData(one.page.ctx.cloud.person());
    later.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.rowsOf(A.id).map((r) => r.answer)).toEqual([S1.optimum.answer]);
  });
  it('a sync still reading when the delete goes out writes nothing after it', async () => {
    const { page: p, server, storage } = signedPage('#/');
    p.ctx.cloud.setPerson(null);
    p.ctx.update((q) => setOptimal(q));
    server.hold.add('load');
    p.ctx.cloud.setPerson(A);
    await flush();
    expect(server.waiting).toBe(1);
    server.hold.add('delete');
    const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
    await flush();
    // A sync asked for while the delete is out does not start.
    const before = server.calls.length;
    await p.ctx.cloud.sync();
    expect(server.calls.length).toBe(before);
    server.hold.clear();
    server.release();
    await deleting;
    await flush();
    await flush();
    expect(server.saves).toEqual([]);
    expect(server.rowsOf(A.id)).toEqual([]);
    expect(stored(storage, personKey(A.id))?.levels).toEqual({});
  });
  it('a sync asked for while the delete is out runs after it: another person signing in meanwhile gets their rows (R3.2-4 a)', async () => {
    const { page: p, server } = signedPage('#/');
    server.rows.set(B.id, new Map([['w1-01', { level_id: 'w1-01', level_key: L1.key, answer: S1.optimum.answer, moves: 5 }]]));
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.hold.add('delete');
    const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
    await flush();
    p.ctx.cloud.setPerson(B);
    await flush();
    expect(server.calls.filter((c) => c === 'load')).toHaveLength(1);
    server.hold.clear();
    server.release();
    await deleting;
    await flush();
    await flush();
    await flush();
    await flush();
    // Bob's read comes after the delete's answer (the delete was asked for first, then Bob's touch).
    expect(server.calls.slice(-3)).toEqual(['delete', 'touch', 'load']);
    expect(p.ctx.progress().levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(p.ctx.cloud.status()).toBe('idle');
  });
  it('a write already out lands before the delete, so the delete removes it too (R3.2-4 b)', async () => {
    const { page: p, server } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.hold.add('save');
    p.ctx.update((q) => setOptimal(q));
    const syncing = p.ctx.cloud.sync();
    await flush();
    expect(server.waiting).toBe(1);
    const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
    await flush();
    expect(server.calls).not.toContain('delete');
    server.hold.clear();
    server.release();
    await syncing;
    expect(await deleting).toEqual({ progress: 1, rules: 0, classes: 0 });
    expect(server.calls.slice(-2)).toEqual(['save', 'delete']);
    expect(server.rowsOf(A.id)).toEqual([]);
  });
  for (const next of ['Bob', 'nobody'] as const) {
    it(`a delete pressed while a sync is out is not sent when the person changes to ${next} meanwhile (R3.3-1)`, async () => {
      const { page: p, server } = signedPage('#/');
      server.rows.set(B.id, new Map([['w1-01', { level_id: 'w1-01', level_key: L1.key, answer: S1.optimum.answer, moves: 5 }]]));
      server.hold.add('load');
      p.ctx.cloud.setPerson(A);
      await flush();
      expect(server.waiting).toBe(1);
      const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
      await flush();
      // Another tab's sign-in (or sign-out) reaches this tab while the delete waits for Ann's read.
      p.ctx.cloud.setPerson(next === 'Bob' ? B : null);
      await flush();
      server.hold.clear();
      server.release();
      await expect(deleting).rejects.toThrow();
      for (let i = 0; i < 4; i++) await flush();
      expect(server.calls).not.toContain('delete');
      expect(server.rowsOf(B.id)).toHaveLength(1);
      if (next === 'Bob') expect(p.ctx.progress().levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    });
  }
  it('the delete waits for every write still out, also an older sync\'s after a newer one has finished (R3.3-3)', async () => {
    const { page: p, server } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.hold.add('save');
    p.ctx.update((q) => setOptimal(q, L1));
    const first = p.ctx.cloud.sync();
    await flush();
    p.ctx.update((q) => setOptimal(q, L2));
    const second = p.ctx.cloud.sync();
    await flush();
    await flush();
    expect(server.waiting).toBe(2);
    // The newer sync's write lands and it finishes; the older one's write is still out.
    server.releaseNewest();
    await second;
    const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
    await flush();
    expect(server.calls).not.toContain('delete');
    server.hold.clear();
    server.release();
    await first;
    await deleting;
    expect(server.calls.slice(-1)).toEqual(['delete']);
    expect(server.rowsOf(A.id)).toEqual([]);
  });
  it('a delete that fails deletes nothing and lets the dropped sync run again', async () => {
    const { page: p, server } = signedPage('#/');
    p.ctx.cloud.setPerson(null);
    p.ctx.update((q) => setOptimal(q));
    server.hold.add('load');
    p.ctx.cloud.setPerson(A);
    await flush();
    server.fail.add('delete');
    server.hold.delete('load');
    // The delete first waits for the sync in progress (R3.2-4 b), here a held read.
    const deleting = p.ctx.cloud.deleteData(p.ctx.cloud.person());
    server.release();
    await expect(deleting).rejects.toThrow();
    await flush();
    await flush();
    await flush();
    expect(server.rowsOf(A.id).map((r) => r.level_id)).toEqual(['w1-01']);
    expect(p.ctx.cloud.status()).toBe('idle');
  });
});

describe('AC-52: a save that fails', () => {
  it('keeps the result on the device with the person’s id, says so with "Try again", and saves it on the next successful write', async () => {
    const { page: p, server, storage } = signedPage('#/level/w1-01');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.fail.add('save');
    solveOnPage(S1.optimum.answer);
    await flush();
    await flush();
    const note = document.querySelector('.sync-note') as HTMLElement;
    expect(note.textContent).toContain(NOT_SAVED);
    expect(note.getAttribute('role')).toBe('status');
    expect(stored(storage, personKey(A.id))?.levels['w1-01'].best?.answer).toEqual(S1.optimum.answer);
    expect(JSON.parse(storage.map.get(PENDING_KEY) ?? 'null')).toEqual({ userId: A.id, levels: ['w1-01'] });
    // "Try again" while it still fails: still waiting.
    control('Try again', note).click();
    await flush();
    await flush();
    expect(note.textContent).toContain(NOT_SAVED);
    server.fail.delete('save');
    control('Try again', note).click();
    await flush();
    await flush();
    expect(note.textContent).toBe('');
    expect(note.hidden).toBe(true);
    expect(storage.map.has(PENDING_KEY)).toBe(false);
    expect(server.rowsOf(A.id).map((r) => r.level_id)).toEqual(['w1-01']);
  });
  it('takes a waiting level with the next successful write, also when the read fails first', async () => {
    const { page: p, server, storage } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.fail.add('load');
    p.ctx.update((q) => setOptimal(q, L1));
    await p.ctx.cloud.sync();
    expect(JSON.parse(storage.map.get(PENDING_KEY) ?? 'null')).toEqual({ userId: A.id, levels: ['w1-01'] });
    server.fail.delete('load');
    p.ctx.update((q) => setOptimal(q, L2));
    await p.ctx.cloud.sync();
    expect(server.rowsOf(A.id).map((r) => r.level_id).sort()).toEqual(['w1-01', 'w1-02']);
    expect(storage.map.has(PENDING_KEY)).toBe(false);
  });
  it('drops a waiting save on the next page when another person, or nobody, is signed in', async () => {
    for (const next of [B, null]) {
      const storage = new FakeStorage();
      storage.map.set(personKey(A.id), JSON.stringify(setOptimal(emptyProgress())));
      storage.map.set(PENDING_KEY, JSON.stringify({ userId: A.id, levels: ['w1-01'] }));
      const { page: p, server } = signedPage('#/', storage);
      p.ctx.cloud.setPerson(next);
      await flush();
      await flush();
      expect(storage.map.has(PENDING_KEY)).toBe(false);
      expect(server.saves.flatMap((s) => s.rows)).toEqual([]);
      expect(markOf('w1-01')).toBe('Not set yet');
      p.app.destroy();
    }
  });
  it('keeps a waiting save of the same person on the next page and writes it', async () => {
    const storage = new FakeStorage();
    storage.map.set(personKey(A.id), JSON.stringify(setOptimal(emptyProgress())));
    storage.map.set(PENDING_KEY, JSON.stringify({ userId: A.id, levels: ['w1-01'] }));
    const { page: p, server } = signedPage('#/', storage);
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(server.rowsOf(A.id).map((r) => r.level_id)).toEqual(['w1-01']);
    expect(storage.map.has(PENDING_KEY)).toBe(false);
  });
  it('reads an unreadable waiting note as none', async () => {
    const storage = new FakeStorage();
    storage.map.set(PENDING_KEY, '{"userId": 4}');
    const { page: p } = signedPage('#/', storage);
    expect(p.ctx.cloud.setPerson(null)).toBe(false);
    expect(storage.map.get(PENDING_KEY)).toBe('{"userId": 4}');
  });
});

describe('AC-51: back to the level after a sign-in that left the page', () => {
  const storage = () => window.localStorage;
  afterEach(() => localStorage.clear());
  it('notes the route when a sign-in control is pressed, and opens it once on the page Google or the emailed link returns to', () => {
    rememberRoute('#/level/w1-02', storage);
    expect(localStorage.getItem(RETURN_KEY)).toBe('#/level/w1-02');
    rememberRoute('#/nowhere', storage);
    expect(localStorage.getItem(RETURN_KEY)).toBe('#/level/w1-02');
    history.replaceState(null, '', '/?code=fake');
    expect(openReturnRoute(window, storage)).toBe('#/level/w1-02');
    expect(location.search + location.hash).toBe('?code=fake#/level/w1-02');
    expect(localStorage.getItem(RETURN_KEY)).toBeNull();
    // Once only, and never over a hash already there, nor without a sign-in in the address.
    history.replaceState(null, '', '/?code=fake');
    expect(openReturnRoute(window, storage)).toBeNull();
    rememberRoute('#/about', storage);
    history.replaceState(null, '', '/?token_hash=abc&type=email#/');
    expect(openReturnRoute(window, storage)).toBeNull();
    history.replaceState(null, '', '/');
    expect(openReturnRoute(window, storage)).toBeNull();
    history.replaceState(null, '', '/?token_hash=abc&type=email');
    expect(openReturnRoute(window, storage)).toBe('#/about');
    localStorage.setItem(RETURN_KEY, 'javascript:alert(1)');
    history.replaceState(null, '', '/?code=x');
    expect(openReturnRoute(window, storage)).toBeNull();
    expect(openReturnRoute({ location: { href: 'not a url', hash: '' }, history } as never, storage)).toBeNull();
    const blocked = () => {
      throw new Error('blocked');
    };
    expect(() => rememberRoute('#/', blocked)).not.toThrow();
    expect(openReturnRoute(window, blocked)).toBeNull();
  });
});

/** A fake of the auth client's surface (test/auth.test.ts's fakeAuth, with sign-in by event). */
function fakeAuth(initial: Session | null) {
  let session = initial;
  const listeners: ((e: string, s: Session | null) => void)[] = [];
  const emit = (event: string, s: Session | null) => {
    session = s;
    for (const l of listeners) l(event, s);
  };
  const auth = {
    signInWithOAuth: vi.fn(async () => ({ data: { provider: 'google', url: 'https://accounts.google.com/o' }, error: null })),
    verifyOtp: vi.fn(async () => {
      emit('SIGNED_IN', sessionOf(A));
      return { data: { user: null, session: null }, error: null };
    }),
    signOut: vi.fn(async () => {
      emit('SIGNED_OUT', null);
      return { error: null };
    }),
    getSession: vi.fn(async () => ({ data: { session }, error: null })),
    onAuthStateChange: vi.fn((cb: (e: string, s: Session | null) => void) => {
      listeners.push(cb);
      return { data: { subscription: { id: 's', callback: cb, unsubscribe: () => listeners.splice(listeners.indexOf(cb), 1) } } };
    }),
  };
  return { client: { auth } as unknown as AuthClient, auth, emit };
}
const sessionOf = (p: { id: string; email: string }) => ({ access_token: `tok-${p.id}`, user: { id: p.id, email: p.email } as User }) as Session;
const HEADER = '<header class="top-bar"><a class="brand" href="#/">Line Break</a><a class="top-link" href="#/about">About</a><hw-theme-toggle></hw-theme-toggle><div id="signin" role="region" aria-label="Account"></div></header><main id="main"></main>';

describe('AC-48: the sign-in controls (startApp with a fake auth client)', () => {
  afterEach(() => localStorage.clear());
  it('draws "Sign in with Google" and "Email code" at the right of the top bar, then the person with "Sign out" and "Delete my account"', async () => {
    document.body.innerHTML = HEADER;
    const server = new FakeServer();
    const auth = fakeAuth(null);
    started = startApp(document, { client: auth.client, account: server.as(() => started?.ctx.cloud.person()?.id ?? null), signIn: { profileClient: false, storage: null } });
    await flush();
    const bar = document.querySelector('.top-bar') as HTMLElement;
    expect(bar.lastElementChild?.id).toBe('signin');
    const names = all('#signin button').map((b) => b.getAttribute('aria-label') ?? b.textContent);
    expect(names.join('|')).toContain(GOOGLE_BUTTON_TEXT);
    expect(names.join('|')).toContain(EMAIL_CODE_TEXT);
    expect(server.touches).toEqual([]);
    auth.emit('SIGNED_IN', sessionOf(A));
    await flush();
    await flush();
    expect(server.touches).toEqual([A.id]);
    expect(all('#signin button').some((b) => (b.textContent ?? '').includes('Sign out'))).toBe(true);
    expect(document.querySelector('#signin .hw-account-delete summary')?.textContent).toBe('Delete my account');
    // A token refresh for the same person: no second call.
    auth.emit('TOKEN_REFRESHED', sessionOf(A));
    await flush();
    expect(server.touches).toEqual([A.id]);
  });
  it('calls touch_person once on a page load with a session', async () => {
    document.body.innerHTML = HEADER;
    const server = new FakeServer();
    const auth = fakeAuth(sessionOf(A));
    started = startApp(document, { client: auth.client, account: server.as(() => A.id), signIn: { profileClient: false, storage: null } });
    await flush();
    await flush();
    expect(server.touches).toEqual([A.id]);
    expect(started.ctx.cloud.person()?.id).toBe(A.id);
  });
  it('returns to the level with its breaks after Google (?code=) and after "Finish signing in" on the emailed link', async () => {
    for (const query of ['?code=fake', '?token_hash=abc&type=email']) {
      document.body.innerHTML = HEADER;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(withLevelState(emptyProgress(), L2, { breaks: [3, 7], moves: 2, history: [[], [3]] })));
      // The sign-in started on w1-02: the press in the controls noted it.
      history.replaceState(null, '', '/#/level/w1-02');
      document.body.innerHTML = HEADER;
      const s0 = startApp(document, { signIn: { storage: null } });
      await flush();
      (document.querySelector('#signin button') as HTMLElement).click();
      s0.stop();
      expect(localStorage.getItem(RETURN_KEY)).toBe('#/level/w1-02');

      history.replaceState(null, '', `/${query}`);
      document.body.innerHTML = HEADER;
      const server = new FakeServer();
      const auth = fakeAuth(null);
      started = startApp(document, { client: auth.client, account: server.as(() => started?.ctx.cloud.person()?.id ?? null), signIn: { profileClient: false, storage: null } });
      expect(started.app.route()).toEqual({ name: 'level', id: 'w1-02' });
      await flush();
      if (query.startsWith('?code')) auth.emit('SIGNED_IN', sessionOf(A));
      else {
        const finish = all('#signin button').find((b) => b.textContent === 'Finish signing in');
        expect(finish).toBeTruthy();
        finish?.click();
      }
      await flush();
      await flush();
      expect(started.ctx.cloud.person()?.id).toBe(A.id);
      expect(started.app.route()).toEqual({ name: 'level', id: 'w1-02' });
      expect(word(2).closest('.row')).not.toBe(word(3).closest('.row'));
      expect(word(6).closest('.row')).not.toBe(word(7).closest('.row'));
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      started.stop();
      started = null;
      localStorage.clear();
    }
  });
  it('draws the buttons in the preview build, which say where sign-in works and make no request', async () => {
    document.body.innerHTML = HEADER;
    started = startApp(document, {});
    await flush();
    expect(started.ctx.cloud.isKnown()).toBe(true);
    expect(started.ctx.cloud.person()).toBeNull();
    expect(all('#signin button').length).toBeGreaterThanOrEqual(2);
    const c = previewAuthClient();
    expect((await c.auth.signInWithOAuth({ provider: 'google' })).error?.message).toBe(PREVIEW_SIGN_IN);
    expect((await c.auth.getSession()).data.session).toBeNull();
    expect(await previewSendLink()).toEqual({ status: 'error', message: PREVIEW_SIGN_IN });
    expect((await c.auth.signOut()).error).toBeNull();
    const sub = c.auth.onAuthStateChange(() => undefined).data.subscription;
    expect(() => sub.unsubscribe()).not.toThrow();
    expect(PREVIEW_SIGN_IN).toContain('line-break.hintwise.org');
  });
  it('needs the main and sign-in elements', () => {
    document.body.innerHTML = '<main id="main"></main>';
    expect(() => startApp(document, {})).toThrow(/signin/);
  });
});

describe('R3.1-2: nothing is drawn, written or tracked before the sign-in state is known', () => {
  afterEach(() => {
    localStorage.clear();
    delete (window as { hintwise?: unknown }).hintwise;
  });
  it('sends no level_start a signed-in person already sent, at three loads of the level, and no press can reach the signed-out copy', async () => {
    const track = vi.fn();
    (window as unknown as { hintwise: unknown }).hintwise = { track };
    const mine = withLevelState({ ...emptyProgress(), tracked: ['level_start:w1-01'] }, L1, { breaks: [4], moves: 1, history: [[]] });
    localStorage.setItem(personKey(A.id), JSON.stringify(mine));
    for (let load = 0; load < 3; load++) {
      document.body.innerHTML = HEADER;
      history.replaceState(null, '', '/#/level/w1-01');
      const auth = fakeAuth(sessionOf(A));
      let answer: (v: unknown) => void = () => undefined;
      auth.auth.getSession.mockImplementation(() => new Promise((r) => (answer = r)) as never);
      started = startApp(document, { client: auth.client, account: new FakeServer().as(() => A.id), signIn: { profileClient: false, storage: null } });
      await flush();
      // The session has not arrived: a "Loading" screen, no editor to press, nothing written or sent.
      expect(document.querySelector('main h1')?.textContent).toBe('Loading');
      expect(document.querySelector('.play .editor')).toBeNull();
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
      answer({ data: { session: sessionOf(A) }, error: null });
      await flush();
      await flush();
      expect(document.querySelector('main h1')?.textContent).toBe(L1.title);
      expect(word(3).closest('.row')).not.toBe(word(4).closest('.row'));
      started.stop();
      started = null;
    }
    expect(track).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(personKey(A.id)) ?? 'null').levels['w1-01'].breaks).toEqual([4]);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
  it('still sends a signed-out visitor’s first level_start once, also in the preview build', async () => {
    const track = vi.fn();
    (window as unknown as { hintwise: unknown }).hintwise = { track };
    document.body.innerHTML = HEADER;
    history.replaceState(null, '', '/#/level/w1-01');
    started = startApp(document, {});
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith('level_start', { level: 'w1-01' });
    started.stop();
    document.body.innerHTML = HEADER;
    started = startApp(document, { client: fakeAuth(null).client, account: new FakeServer().as(() => null), signIn: { profileClient: false, storage: null } });
    await flush();
    expect(document.querySelector('main h1')?.textContent).toBe(L1.title);
    expect(track).toHaveBeenCalledTimes(1);
  });
  it('keeps the static first screen on the home route until the state is known', async () => {
    document.body.innerHTML = HEADER.replace('<main id="main"></main>', '<main id="main"><section class="screen home"><h1>Line Break</h1></section></main>');
    history.replaceState(null, '', '/');
    const auth = fakeAuth(null);
    let answer: (v: unknown) => void = () => undefined;
    auth.auth.getSession.mockImplementation(() => new Promise((r) => (answer = r)) as never);
    started = startApp(document, { client: auth.client, account: new FakeServer().as(() => null), signIn: { profileClient: false, storage: null } });
    await flush();
    expect(document.querySelector('main .home h1')?.textContent).toBe('Line Break');
    expect(document.querySelector('main .worlds')).toBeNull();
    answer({ data: { session: null }, error: null });
    await flush();
    expect(document.querySelector('main .worlds')).not.toBeNull();
  });
});

describe('R3.2-6: another tab’s change before the sign-in state is known draws nothing', () => {
  afterEach(() => localStorage.clear());
  it('keeps the static first screen on a storage event while the session is on its way', async () => {
    document.body.innerHTML = HEADER.replace('<main id="main"></main>', '<main id="main"><section class="screen home"><h1>Line Break</h1></section></main>');
    history.replaceState(null, '', '/');
    const auth = fakeAuth(sessionOf(A));
    let answer: (v: unknown) => void = () => undefined;
    auth.auth.getSession.mockImplementation(() => new Promise((r) => (answer = r)) as never);
    started = startApp(document, { client: auth.client, account: new FakeServer().as(() => A.id), signIn: { profileClient: false, storage: null } });
    await flush();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(setOptimal(emptyProgress())));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    expect(document.querySelector('main .worlds')).toBeNull();
    expect(document.querySelector('main')?.textContent).not.toContain('Optimal');
    answer({ data: { session: sessionOf(A) }, error: null });
    await flush();
    await flush();
    expect(document.querySelector('main .worlds')).not.toBeNull();
  });
});

describe('R3.2-5: the busy guards and the retry flag', () => {
  it('ignores a second "Yes, delete my data" and "Keep it" while the delete is out (M30, M31)', async () => {
    const { page: p, server } = signedPage('#/me');
    p.ctx.cloud.setPerson(A);
    p.ctx.update((q) => setOptimal(q));
    await p.ctx.cloud.sync();
    control('Delete my data').click();
    server.hold.add('delete');
    const yes = control('Yes, delete my data');
    yes.click();
    yes.click();
    control('Keep it').click();
    expect((document.querySelector('.me .confirm') as HTMLElement).hidden).toBe(false);
    server.hold.clear();
    server.release();
    await flush();
    await flush();
    expect(server.calls.filter((c) => c === 'delete')).toHaveLength(1);
    expect(document.querySelector('.me-message')?.textContent).toContain('1 level of progress');
  });
  it('shows no line for a later save once a "Try again" has succeeded (M32)', async () => {
    const { page: p, server } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.fail.add('save');
    p.ctx.update((q) => setOptimal(q));
    await p.ctx.cloud.sync();
    const note = document.querySelector('.sync-note') as HTMLElement;
    server.fail.delete('save');
    control('Try again', note).click();
    await flush();
    await flush();
    expect(note.hidden).toBe(true);
    server.hold.add('load');
    p.ctx.update((q) => setOptimal(q, L2));
    void p.ctx.cloud.sync();
    await flush();
    expect(p.ctx.cloud.status()).toBe('syncing');
    expect(note.hidden).toBe(true);
    server.hold.clear();
    server.release();
    await flush();
  });
});

describe('R3.1-10: a sign-in keeps the open reveal', () => {
  it('keeps the reveal and the histogram on a sign-in from nobody, and still draws again at a sign-out or another person', async () => {
    const { page: p } = signedPage('#/level/w1-01');
    p.ctx.cloud.setPerson(null);
    solveOnPage(S1.optimum.answer);
    expect(document.querySelector('#reveal-title')).not.toBeNull();
    p.ctx.cloud.setPerson(A);
    await flush();
    expect(document.querySelector('#reveal-title')).not.toBeNull();
    p.ctx.cloud.setPerson(B);
    expect(document.querySelector('#reveal-title')).toBeNull();
    solveOnPage(S1.optimum.answer);
    p.ctx.cloud.setPerson(null);
    expect(document.querySelector('#reveal-title')).toBeNull();
  });
});

describe('AC-53: #/me', () => {
  it('signed in: the solved levels with scores, "Download my data" saving the export, and "Delete my data" with one confirmation', async () => {
    const { page: p, server, storage } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    p.ctx.update((q) => setGreedy(setOptimal(q, L1), L2));
    await p.ctx.cloud.sync();
    go('#/me');
    const text = () => document.querySelector('main')?.textContent ?? '';
    expect(text()).toContain(`Signed in as ${A.email}`);
    expect(all('.solved-list li').map((li) => li.textContent)).toEqual([
      `World 1, level 1: ${L1.title} — Optimal · best ${S1.optimum.total}`,
      `World 1, level 2: ${L2.title} — Set · best ${S2.greedyTotal}`,
    ]);
    const saved: { name: string; text: string }[] = [];
    vi.spyOn(io, 'download').mockImplementation((name, t) => void saved.push({ name, text: t }));
    control('Download my data').click();
    await flush();
    expect(saved[0].name).toBe(EXPORT_FILE);
    // CR-8: the function's answer as it came, and beside it the sign-in's email and name ("none": this person has none).
    expect(JSON.parse(saved[0].text)).toMatchObject({ email: A.email, name: 'none', export_my_data: { format: 'line-break-export-1', progress: [{ level_id: 'w1-01' }, { level_id: 'w1-02' }] } });
    expect(Object.keys(JSON.parse(saved[0].text))).toEqual(['email', 'name', 'export_my_data']);
    expect(text()).toContain(`Your data is saved as ${EXPORT_FILE}.`);
    server.fail.add('export');
    control('Download my data').click();
    await flush();
    expect(text()).toContain(ME_TEXT.downloadFailed);

    control('Delete my data').click();
    expect(text()).toContain(ME_TEXT.deleteWhat);
    control('Keep it').click();
    expect(document.activeElement).toBe(control('Delete my data'));
    expect(server.rowsOf(A.id)).toHaveLength(2);
    server.fail.add('delete');
    control('Delete my data').click();
    control('Yes, delete my data').click();
    await flush();
    expect(text()).toContain(ME_TEXT.deleteFailed);
    // R3.F2-1: a refusal of an expired sign-in (D-99) comes from a server that answered, so the words name no cause.
    for (const t of [ME_TEXT.deleteFailed, ME_TEXT.downloadFailed]) {
      expect(t).not.toMatch(/did not answer|database|server|connection/);
      expect(t).toMatch(/Try again\.$/);
    }
    expect(ME_TEXT.deleteFailed).toContain('Nothing was deleted.');
    expect(server.rowsOf(A.id)).toHaveLength(2);
    server.fail.delete('delete');
    const deviceBefore = storage.map.get(DEVICE_KEY);
    control('Yes, delete my data').click();
    await flush();
    expect(text()).toContain(deletedText({ progress: 2, rules: 0, classes: 0 }));
    expect(server.rowsOf(A.id)).toEqual([]);
    expect(stored(storage, personKey(A.id))?.levels).toEqual({});
    expect(storage.map.get(DEVICE_KEY)).not.toBe(deviceBefore);
    expect(text()).toContain(ME_TEXT.nothing);
  });
  it('says what was deleted in words', () => {
    expect(deletedText({ progress: 1, rules: 1, classes: 1 })).toBe('Deleted from your account: 1 level of progress, 1 saved rule and 1 class. This browser’s copy is cleared too.');
    expect(deletedText({ progress: 1200, rules: 0, classes: 3 })).toBe('Deleted from your account: 1,200 levels of progress, no saved rule and 3 classes. This browser’s copy is cleared too.');
  });
  it('signed out: "Your progress is kept in this browser." with "Clear it", which renews the device id (R1b.1-3)', () => {
    const { page: p, storage } = signedPage('#/me');
    p.ctx.update((q) => setOptimal(q));
    p.ctx.cloud.setPerson(null);
    p.ctx.device.id();
    const deviceBefore = storage.map.get(DEVICE_KEY);
    const text = () => document.querySelector('main')?.textContent ?? '';
    expect(text()).toContain(ME_TEXT.signedOut);
    expect(all('.solved-list li')).toHaveLength(1);
    control('Clear it').click();
    expect(text()).toContain(ME_TEXT.clearWhat);
    control('Yes, clear it').click();
    expect(text()).toContain(ME_TEXT.cleared);
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
    expect(storage.map.get(DEVICE_KEY)).not.toBe(deviceBefore);
    expect(text()).toContain(ME_TEXT.nothing);
  });
  it('says "Loading" until the sign-in state is known, and "Loading your progress" while the account is read', async () => {
    const { page: p, server } = signedPage('#/me');
    expect(document.querySelector('main')?.textContent).toContain('Loading');
    server.hold.add('load');
    p.ctx.cloud.setPerson(A);
    expect(document.querySelector('main')?.textContent).toContain(ME_TEXT.loading);
    // Manager m7, Observation 5: not "Nothing solved yet." while the account's progress is on its way.
    expect(document.querySelector('main')?.textContent).not.toContain(ME_TEXT.nothing);
    server.release();
    await flush();
    await flush();
    expect(document.querySelector('main')?.textContent).not.toContain(ME_TEXT.loading);
    // The account holds nothing: now it says so.
    expect(document.querySelector('main')?.textContent).toContain(ME_TEXT.nothing);
  });
  it('shows the "Delete my account" control, and its farewell once on the signed-out screen that follows', async () => {
    const storage = new FakeStorage();
    let done: (m: string) => void = () => undefined;
    const p = mount('#/me', storage, new FakeApi(), undefined, {
      account: new FakeServer().as(() => A.id),
      accountControl: (onDone) => {
        done = onDone;
        const d = document.createElement('details');
        d.className = 'hw-account-delete';
        return d;
      },
    });
    page = p;
    p.ctx.cloud.setPerson(A);
    expect(document.querySelector('main .hw-account-delete')).toBeTruthy();
    done('Your account is deleted.');
    expect(document.querySelector('main')?.textContent).toContain('Your account is deleted.');
    p.ctx.cloud.setPerson(null);
    expect(document.querySelector('main')?.textContent).toContain('Your account is deleted.');
    go('#/');
    go('#/me');
    expect(document.querySelector('main')?.textContent).not.toContain('Your account is deleted.');
  });
  it('lists a level whose best no longer fits as changed', () => {
    const { page: p } = signedPage('#/me');
    p.ctx.update((q) => ({ ...q, levels: { 'w1-01': { key: 'w1-01.00000000', breaks: [], moves: 0, history: [], best: { key: 'w1-01.00000000', answer: [1], total: 3 } } } }));
    p.ctx.cloud.setPerson(null);
    expect(all('.solved-list li')[0].textContent).toContain('This level has changed');
  });
});

describe('R3.1-5 (CR-8): the downloaded file carries the sign-in’s email and name', () => {
  it('writes them beside export_my_data’s answer, "none" when missing, and takes the name from the session', () => {
    const data = { ok: true, format: 'line-break-export-1' };
    expect(JSON.parse(exportFile(data, { email: 'ann@example.com', name: 'Ann Example' }))).toEqual({ email: 'ann@example.com', name: 'Ann Example', export_my_data: data });
    expect(JSON.parse(exportFile(data, { email: null }))).toEqual({ email: 'none', name: 'none', export_my_data: data });
    expect(personOf({ id: 'u', email: 'a@b.c', user_metadata: { full_name: 'Ann Example' } })).toEqual({ id: 'u', email: 'a@b.c', name: 'Ann Example' });
    expect(personOf({ id: 'u', user_metadata: { full_name: '  ' } })).toEqual({ id: 'u', email: null, name: null });
    expect(personOf({ id: 'u' })).toEqual({ id: 'u', email: null, name: null });
  });
  it('takes a new name for the same person without a change of person', () => {
    const { page: p } = signedPage('#/');
    p.ctx.cloud.setPerson(A);
    expect(p.ctx.cloud.setPerson({ ...A, name: 'Ann' })).toBe(false);
    expect(p.ctx.cloud.person()?.name).toBe('Ann');
  });
});

describe('R3.1-4: "Delete my account" on #/me ends with its message', () => {
  const ENV = { VITE_SUPABASE_URL: 'https://auth.hintwise.org', VITE_SUPABASE_ANON_KEY: 'anon-key' };
  for (const order of ['deleted: sign-out first, then the message', 'sign in again: the message first, then the sign-out'] as const) {
    it(`shows the template's message on the signed-out screen (${order})`, async () => {
      const storage = new FakeStorage();
      const answer = order.startsWith('deleted') ? { status: 'deleted', message: 'Your account is deleted.' } : { status: 'reauth', message: 'Sign in again.' };
      const fetchStub = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }));
      const ref: { page?: Page } = {};
      const client = {
        auth: {
          getSession: async () => ({ data: { session: { access_token: 'tok', user: { id: A.id } } }, error: null }),
          // As supabase-js: the sign-out's event reaches the page before signOut resolves.
          signOut: async () => {
            ref.page?.ctx.cloud.setPerson(null);
            return { error: null };
          },
        },
      } as unknown as AuthClient;
      const p = mount('#/me', storage, new FakeApi(), undefined, {
        account: new FakeServer().as(() => A.id),
        accountControl: (onDone) => deleteAccountControl({ client, env: ENV, fetch: fetchStub as unknown as typeof fetch, onDone }),
      });
      ref.page = p;
      page = p;
      p.ctx.cloud.setPerson(A);
      const box = document.querySelector('main .hw-account-delete') as HTMLDetailsElement;
      box.open = true;
      const input = box.querySelector('input') as HTMLInputElement;
      input.value = 'DELETE';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (order.startsWith('deleted')) {
        (box.querySelector('form') as HTMLFormElement).requestSubmit();
        await flush();
        await flush();
        expect(p.ctx.cloud.person()).toBeNull();
        expect(document.querySelector('.me-message')?.textContent).toBe('Your account is deleted.');
      } else {
        // "Sign in again" calls back before its sign-out.
        (box.querySelector('form') as HTMLFormElement).requestSubmit();
        await flush();
        await flush();
        const again = all('main button').find((b) => b.textContent === 'Sign in again');
        again?.click();
        await flush();
        expect(p.ctx.cloud.person()).toBeNull();
        expect(document.querySelector('.me-message')?.textContent).toContain('Sign in again');
      }
      // Shown once: the next signed-out visit to #/me has no message.
      go('#/');
      go('#/me');
      expect(document.querySelector('.me-message')?.textContent).toBe('');
    });
  }
});

describe('R3.1-6: the return note is written only by a sign-in that can leave the page', () => {
  afterEach(() => localStorage.clear());
  it('notes the route for Google and for sending a code, never for Sign out, and forgets it at a change of person', async () => {
    document.body.innerHTML = HEADER;
    history.replaceState(null, '', '/#/level/w1-02');
    const auth = fakeAuth(sessionOf(A));
    started = startApp(document, { client: auth.client, account: new FakeServer().as(() => started?.ctx.cloud.person()?.id ?? null), signIn: { profileClient: false, storage: null } });
    await flush();
    await flush();
    all('#signin button').find((b) => (b.textContent ?? '').includes('Sign out'))?.click();
    await flush();
    expect(localStorage.getItem(RETURN_KEY)).toBeNull();
    all('#signin button').find((b) => b.classList.contains('hw-signin-google'))?.click();
    expect(localStorage.getItem(RETURN_KEY)).toBe('#/level/w1-02');
    localStorage.removeItem(RETURN_KEY);
    all('#signin button').find((b) => b.classList.contains('hw-signin-magic'))?.click();
    expect(localStorage.getItem(RETURN_KEY)).toBeNull();
    const email = document.querySelector('#signin input[type="email"]') as HTMLInputElement;
    email.value = 'ann@example.com';
    (email.closest('form') as HTMLFormElement).requestSubmit();
    expect(localStorage.getItem(RETURN_KEY)).toBe('#/level/w1-02');
    // The code typed here signs in: the page stayed, so the note goes.
    auth.emit('SIGNED_IN', sessionOf(A));
    await flush();
    expect(localStorage.getItem(RETURN_KEY)).toBeNull();
  });
});

describe('R3.1-14: each account request carries the token of the session the page’s person came from', () => {
  afterEach(() => localStorage.clear());
  it('gives the account the access token onAuth delivered, changing with the person', async () => {
    document.body.innerHTML = HEADER;
    history.replaceState(null, '', '/#/');
    const auth = fakeAuth(null);
    let token: () => string | null = () => 'unset';
    const server = new FakeServer();
    started = startApp(document, {
      client: auth.client,
      accountFor: (t) => {
        token = t;
        return server.as(() => started?.ctx.cloud.person()?.id ?? null);
      },
      signIn: { profileClient: false, storage: null },
    });
    await flush();
    expect(token()).toBeNull();
    auth.emit('SIGNED_IN', sessionOf(A));
    expect(token()).toBe(`tok-${A.id}`);
    auth.emit('SIGNED_IN', sessionOf(B));
    expect(token()).toBe(`tok-${B.id}`);
    auth.emit('SIGNED_OUT', null);
    expect(token()).toBeNull();
  });
});

describe('R3.1-7: busy buttons keep the keyboard focus', () => {
  it('keeps the focus on "Try again" while the save runs and when it fails again, and on "Download my data"', async () => {
    const { page: p, server } = signedPage('#/me');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    server.fail.add('save');
    p.ctx.update((q) => setOptimal(q));
    await p.ctx.cloud.sync();
    const note = document.querySelector('.sync-note') as HTMLElement;
    const again = control('Try again', note);
    again.focus();
    server.hold.add('load');
    again.click();
    expect(note.textContent).toContain('Saving to your account');
    expect(document.activeElement).toBe(again);
    expect(again.getAttribute('aria-disabled')).toBe('true');
    again.click();
    expect(server.waiting).toBe(1);
    server.hold.clear();
    server.release();
    await flush();
    await flush();
    expect(note.textContent).toContain(NOT_SAVED);
    expect(document.activeElement).toBe(again);
    server.fail.delete('save');
    again.click();
    await flush();
    await flush();
    expect(note.hidden).toBe(true);
    // The line goes once saved: the focus goes to the screen's heading, not to the page.
    expect(document.activeElement).toBe(document.querySelector('main h1'));

    vi.spyOn(io, 'download').mockImplementation(() => undefined);
    server.hold.add('export');
    const download = control('Download my data');
    download.focus();
    download.click();
    expect(document.activeElement).toBe(download);
    expect(download.getAttribute('aria-disabled')).toBe('true');
    download.click();
    expect(server.calls.filter((c) => c === 'export')).toHaveLength(1);
    server.release();
    await flush();
    expect(download.getAttribute('aria-disabled')).toBe('false');
    expect(document.activeElement).toBe(download);
  });
});

describe('AC-53: About covers signed-in progress, the sign-in record and the sign-in panel’s items (S3-5 e)', () => {
  it('says each as section 5’s table does, with Resend and Google among the processors', () => {
    page = mount('#/about');
    const text = document.body.textContent ?? '';
    for (const s of [STORED.signIn, STORED.account, STORED.record, STORED.panel, STORED.export]) expect(text).toContain(s);
    expect(STORED.account).toMatch(/until you delete it or your account/);
    expect(STORED.account).toMatch(/“Delete my data”/);
    expect(STORED.account).toMatch(/whoever administers the database/);
    expect(STORED.record).toMatch(/“Delete my data” keeps it/);
    expect(STORED.record).toMatch(/administrators can see it \(your email address, name, first and last visit\)/);
    expect(STORED.panel).toContain('hintwise.browserId');
    expect(STORED.panel).toContain('hintwise.signInCodeAt');
    expect(STORED.processors).toMatch(/Resend sends the sign-in email/);
    expect(STORED.processors).toMatch(/Google signs you in/);
    expect(STORED.processors).toMatch(/Turnstile/);
    expect(text).not.toContain('There is no sign-in');
    // CR-8 and CR-9 (R3.1-5): the file's email and name, and a session that ends without a sign-out.
    expect(STORED.export).toMatch(/the email address and name of your account/);
    expect(STORED.export).not.toMatch(/not in it/);
    expect(STORED.account).toMatch(/If your session ends another way \(it expires or is revoked\), your copy stays in this browser, shown to no one, until you sign in here again, use “Delete my data”, or clear this site’s data\./);
    expect(STORED.panel).toMatch(/The browser id stays until this site’s data is cleared; the time, until a code signs you in/);
    expect(STORED.panel).toMatch(/Pressing “Sign in with Google”, or sending a code/);
  });
});

describe('AC-54: #/admin', () => {
  const users = [
    { user_id: B.id, email: B.email, display_name: null, first_seen: '2026-12-28T10:00:00Z', last_seen: '2026-12-28T11:00:00Z' },
    { user_id: A.id, email: A.email, display_name: 'Ann Example', first_seen: '2026-12-01T09:05:00Z', last_seen: '2026-12-27T08:00:00Z' },
  ];
  const stats = { keys: [{ level_key: L1.key, rows: 1234, players: 1200 }, { level_key: L2.key, rows: 5, players: 5 }], other_keys: 3, other_rows: 7, total_rows: 1246, class_rows: 40, today_rows: 12, classes: 2, members: 9 };

  it('lists people newest first, the answers and players of each key, the other keys, and the totals', async () => {
    const server = new FakeServer();
    server.admins.add(A.id);
    server.users = users;
    server.stats = stats;
    const { page: p } = signedPage('#/admin', new FakeStorage(), server);
    expect(document.querySelector('h1')?.textContent).toBe('Loading');
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(document.querySelector('h1')?.textContent).toBe('Admin');
    const rows = all('.admin-table')[0].querySelectorAll('tbody tr');
    expect([...rows].map((r) => r.textContent)).toEqual([
      `${B.email}—2026-12-28 10:00 UTC2026-12-28 11:00 UTC`,
      `${A.email}Ann Example2026-12-01 09:05 UTC2026-12-27 08:00 UTC`,
    ]);
    const keys = [...all('.admin-table')[1].querySelectorAll('tbody tr')].map((r) => r.textContent);
    expect(keys).toEqual([`${L1.key}1,2341,200`, `${L2.key}55`]);
    const text = document.querySelector('main')?.textContent ?? '';
    expect(text).toContain('Other keys: 3 keys with 7 answers.');
    expect(text).toContain('Answers in all: 1,246');
    expect(text).toContain('Answers and class answers today (UTC): 12');
    expect(text).toContain('Classes: 2');
    expect(text).toContain('Class members: 9');
    expect(document.title).toBe('Admin · Line Break');
  });
  it('says "Nobody has signed in yet." and "No answers yet." when empty', async () => {
    const server = new FakeServer();
    server.admins.add(A.id);
    const { page: p } = signedPage('#/admin', new FakeStorage(), server);
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(document.querySelector('main')?.textContent).toContain(NOBODY);
    expect(document.querySelector('main')?.textContent).toContain('No answers yet.');
  });
  it('says when the figures could not be loaded, with "Try again"', async () => {
    const server = new FakeServer();
    server.admins.add(A.id);
    server.fail.add('adminStats');
    const { page: p } = signedPage('#/admin', new FakeStorage(), server);
    p.ctx.cloud.setPerson(A);
    await flush();
    await flush();
    expect(document.querySelector('main')?.textContent).toContain(ADMIN_FAILED);
    server.fail.delete('adminStats');
    control('Try again').click();
    expect(document.activeElement?.textContent).toBe('Loading');
    await flush();
    await flush();
    expect(document.querySelector('h1')?.textContent).toBe('Admin');
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });
  it('is "That page is not here" for anyone else, signed in or not, under the not-found title (R3.1-8)', async () => {
    const { page: p } = signedPage('#/admin');
    p.ctx.cloud.setPerson(B);
    expect(document.title).toBe('Not here · Line Break');
    await flush();
    await flush();
    expect(document.querySelector('h1')?.textContent).toBe('That page is not here');
    expect(document.title).toBe('Not here · Line Break');
    p.ctx.cloud.setPerson(null);
    expect(document.querySelector('h1')?.textContent).toBe('That page is not here');
    // The preview build: nobody can sign in.
    page?.app.destroy();
    page = mount('#/admin');
    page.ctx.cloud.setPerson(null);
    expect(document.querySelector('h1')?.textContent).toBe('That page is not here');
  });
  it('drops an answer that comes after the screen was left', async () => {
    const server = new FakeServer();
    server.admins.add(A.id);
    server.hold.add('adminUsers');
    const { page: p } = signedPage('#/admin', new FakeStorage(), server);
    p.ctx.cloud.setPerson(A);
    await flush();
    go('#/about');
    server.release();
    await flush();
    expect(document.querySelector('h1')?.textContent).toBe('About Line Break');
    server.fail.add('adminUsers');
    server.hold.add('adminUsers');
    go('#/admin');
    await flush();
    go('#/');
    server.release();
    await flush();
    expect(document.querySelector('h1')?.textContent).toBe('Line Break');
  });
  it('writes a time that is not one as it came', () => {
    expect(utcText('soon')).toBe('soon');
  });
});
