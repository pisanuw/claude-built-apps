/**
 * Where World 4's rule is kept (src/lib/rule-store.ts, AC-65 and S3-3), apart from the page: the device's copy with
 * storage blocked, full or unreadable; a change of person; the account's rule arriving after the person changed; and
 * the recorded best (AC-67) only for the hash it was posted under.
 */
import { describe, expect, it } from 'vitest';
import { RECORDED_KEY, RULE_KEY, RuleKeeper, ruleKey } from '../src/lib/rule-store';
import type { Cloud } from '../src/lib/cloud';
import type { RuleApi } from '../src/lib/rule-api';
import { STARTER_RULE } from '../src/rules/starter';
import { MAX_RULE_CHARACTERS } from '../src/rules/limits';
import { FakeStorage, flush } from './helpers/page';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b1';

/** The part of the cloud the keeper uses: who is signed in, and the "person" event. */
function fakeCloud(start: string | null = null) {
  let id = start;
  const listeners = new Set<(e: string) => void>();
  const cloud = {
    person: () => (id ? { id, email: null, name: null } : null),
    on: (f: (e: string) => void) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
  } as unknown as Cloud;
  const sign = (next: string | null) => {
    id = next;
    for (const f of listeners) f('person');
  };
  return { cloud, sign };
}

/** An account whose calls the test settles one by one. */
class HeldRules implements RuleApi {
  rows = new Map<string, string>();
  waiting: { what: string; go: (fail: boolean) => void }[] = [];
  private wait(what: string) {
    return new Promise<void>((resolve, reject) => this.waiting.push({ what, go: (fail) => (fail ? reject(new Error('down')) : resolve()) }));
  }
  async load(userId: string) {
    await this.wait(`load ${userId}`);
    return this.rows.get(userId) ?? null;
  }
  async save(userId: string, source: string) {
    await this.wait(`save ${userId}`);
    this.rows.set(userId, source);
  }
  /** Releases the call waiting at `i` (0 is the oldest). */
  nextAt(i: number) {
    const [w] = this.waiting.splice(i, 1);
    w.go(false);
    return w.what;
  }
  next(fail = false) {
    const w = this.waiting.shift();
    if (!w) throw new Error('nothing waiting');
    w.go(fail);
    return w.what;
  }
}

const store = (s: FakeStorage) => () => s as unknown as Storage;

describe('the device’s copy', () => {
  it('shows the starter with nothing kept, keeps a change, and clips a rule longer than the limit', () => {
    const s = new FakeStorage();
    const k = new RuleKeeper(store(s), fakeCloud().cloud, null);
    expect(k.source()).toBe(STARTER_RULE);
    expect(k.offer()).toBeNull();
    k.set('x'.repeat(MAX_RULE_CHARACTERS + 5));
    expect(k.source()).toHaveLength(MAX_RULE_CHARACTERS);
    expect(JSON.parse(s.map.get(RULE_KEY) ?? '')).toEqual({ source: 'x'.repeat(MAX_RULE_CHARACTERS) });
  });

  it('with storage blocked, full or missing, the page keeps its own copy; an unreadable copy counts as none', () => {
    for (const make of [() => Object.assign(new FakeStorage(), { throwing: true }), () => Object.assign(new FakeStorage(), { readOnly: true })]) {
      const s = make();
      const k = new RuleKeeper(store(s), fakeCloud().cloud, null);
      k.set('mine');
      expect(k.source()).toBe('mine');
      k.setRecorded({ key: 'w4-set.00000000', hash: 'h', total: 1, steps: 2, optimal: false });
      expect(k.recorded('w4-set.00000000', 'h')).toMatchObject({ total: 1 });
      k.clearDevice();
      expect(k.source()).toBe(STARTER_RULE);
      expect(k.anyRecorded()).toBeNull();
    }
    const none = new RuleKeeper(() => null, fakeCloud().cloud, null);
    none.set('kept here');
    expect(none.source()).toBe('kept here');
    const odd = new FakeStorage();
    odd.map.set(RULE_KEY, '{not json');
    odd.map.set(RECORDED_KEY, '{not json');
    const k = new RuleKeeper(store(odd), fakeCloud().cloud, null);
    expect(k.source()).toBe(STARTER_RULE);
    expect(k.recorded('k', 'h')).toBeNull();
    expect(k.anyRecorded()).toBeNull();
    odd.map.set(RULE_KEY, JSON.stringify({ source: 7 }));
    expect(k.source()).toBe(STARTER_RULE);
  });

  it('the offer buttons do nothing with no offer or no copy; save and load do nothing signed out or without an account', async () => {
    const s = new FakeStorage();
    const k = new RuleKeeper(store(s), fakeCloud().cloud, null);
    k.useOffer();
    k.dropOffer();
    expect(s.map.size).toBe(0);
    await k.save();
    await k.load();
    expect(k.status()).toBe('idle');
    const api = new HeldRules();
    const out = new RuleKeeper(store(s), fakeCloud().cloud, api);
    await out.save();
    await out.load();
    expect(api.waiting).toHaveLength(0);
  });
});

describe('a change of person (AC-50, S3-3)', () => {
  it('starts signed in: the account is read; nothing kept here and none in the account stays the starter, unsaved', async () => {
    const s = new FakeStorage();
    const api = new HeldRules();
    const { cloud } = fakeCloud(A);
    const k = new RuleKeeper(store(s), cloud, api);
    expect(k.status()).toBe('loading');
    expect(api.next()).toBe(`load ${A}`);
    await flush();
    expect(k.status()).toBe('idle');
    expect(k.source()).toBe(STARTER_RULE);
    expect(api.waiting).toHaveLength(0);
  });

  it('an account’s rule read for a person who has since gone is dropped; a save for them reports nothing', async () => {
    const s = new FakeStorage();
    const api = new HeldRules();
    api.rows.set(A, 'Ann’s');
    const { cloud, sign } = fakeCloud();
    const k = new RuleKeeper(store(s), cloud, api);
    sign(A);
    sign(B);
    expect(api.next()).toBe(`load ${A}`);
    await flush();
    expect(k.source()).toBe(STARTER_RULE);
    expect(s.map.has(ruleKey(A))).toBe(false);
    // B's load fails, and is said; nothing is saved for B until a read succeeds (R5.1-6).
    api.next(true);
    await flush();
    expect(k.status()).toBe('unloaded');
    k.set('Bob’s');
    await k.save();
    expect(api.waiting).toHaveLength(0);
    // Read again: B's account is empty, so the browser's rule is saved there; a save finishing after B left changes
    // nothing.
    void k.load();
    api.next();
    await flush();
    expect(api.waiting.map((w) => w.what)).toEqual([`save ${B}`]);
    sign(null);
    api.next(true);
    await flush();
    expect(k.status()).toBe('idle');
  });

  it('an offer kept from before survives a reload, and is dropped once it equals the account’s rule', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'old', offer: 'from this browser' }));
    const api = new HeldRules();
    api.rows.set(A, 'account’s');
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    expect([k.source(), k.offer()]).toEqual(['account’s', 'old']);
    k.set('edited');
    expect(k.offer()).toBe('old');
    api.rows.set(A, 'old');
    void k.load();
    api.next();
    await flush();
    expect([k.source(), k.offer()]).toEqual(['old', 'edited']);
    s.map.set(ruleKey(A), JSON.stringify({ source: 'old', offer: 'old' }));
    void k.load();
    api.next();
    await flush();
    expect(k.offer()).toBeNull();
  });
});

describe('the recorded best (AC-67)', () => {
  it('counts only for its own set key and hash, and goes with a change of person', () => {
    const s = new FakeStorage();
    const { cloud, sign } = fakeCloud();
    const k = new RuleKeeper(store(s), cloud, null);
    k.setRecorded({ key: 'w4-set.aaaaaaaa', hash: 'h1', total: 300, steps: 9, optimal: true });
    expect(k.recorded('w4-set.aaaaaaaa', 'h1')).toEqual({ key: 'w4-set.aaaaaaaa', hash: 'h1', total: 300, steps: 9, optimal: true });
    expect(k.recorded('w4-set.aaaaaaaa', 'h2')).toBeNull();
    expect(k.recorded('w4-set.bbbbbbbb', 'h1')).toBeNull();
    expect(k.anyRecorded()).toMatchObject({ total: 300 });
    s.map.set(RECORDED_KEY, JSON.stringify({ key: 'w4-set.aaaaaaaa', hash: 'h1', total: 'x', steps: 9 }));
    expect(k.recorded('w4-set.aaaaaaaa', 'h1')).toBeNull();
    expect(k.anyRecorded()).toBeNull();
    k.setRecorded({ key: 'w4-set.aaaaaaaa', hash: 'h1', total: 300, steps: 9, optimal: true });
    // A sign-in from nobody keeps the device id, and the best with it (R5.1-5: each signed-in page load is one).
    sign(A);
    expect(k.recorded('w4-set.aaaaaaaa', 'h1')).toMatchObject({ total: 300 });
    // Signing out renews the device id: the best goes. So does a change from one person to another.
    sign(null);
    expect(s.map.has(RECORDED_KEY)).toBe(false);
    sign(A);
    k.setRecorded({ key: 'w4-set.aaaaaaaa', hash: 'h1', total: 300, steps: 9, optimal: true });
    sign(B);
    expect(s.map.has(RECORDED_KEY)).toBe(false);
  });
});

describe('R5.1-6: nothing replaces the account’s rule before it has been read', () => {
  const start = (deviceRule = 'browser rule') => {
    const s = new FakeStorage();
    s.map.set(RULE_KEY, JSON.stringify({ source: deviceRule }));
    const api = new HeldRules();
    api.rows.set(A, 'account rule');
    const { cloud, sign } = fakeCloud();
    const k = new RuleKeeper(store(s), cloud, api);
    sign(A);
    return { s, api, k };
  };

  it('K1: the read failed; Run (a save) leaves the account’s rule, and the browser’s is offered once a read succeeds', async () => {
    const { api, k } = start();
    api.next(true);
    await flush();
    expect(k.status()).toBe('unloaded');
    expect(k.source()).toBe('browser rule');
    await k.save();
    expect(api.waiting).toHaveLength(0);
    expect(api.rows.get(A)).toBe('account rule');
    void k.load();
    api.next();
    await flush();
    expect([k.source(), k.offer(), k.offerWhy()]).toEqual(['account rule', 'browser rule', 'before']);
    expect(api.rows.get(A)).toBe('account rule');
  });

  it('K2: the read still out; a save does nothing, and the read then shows the account’s rule with the browser’s offered', async () => {
    const { api, k } = start();
    await k.save();
    expect(api.waiting.map((w) => w.what)).toEqual([`load ${A}`]);
    api.next();
    await flush();
    expect([k.source(), k.offer()]).toEqual(['account rule', 'browser rule']);
    expect(api.rows.get(A)).toBe('account rule');
    // After the read, a save goes (the nearest case the code got right).
    k.set('edited');
    void k.save();
    expect(api.next()).toBe(`save ${A}`);
    await flush();
    expect(api.rows.get(A)).toBe('edited');
  });
});

describe('S3-3 at sign-in', () => {
  it('a signed-out rule equal to the account’s, or the starter, is not offered', async () => {
    for (const device of ['account rule', STARTER_RULE]) {
      const s = new FakeStorage();
      s.map.set(RULE_KEY, JSON.stringify({ source: device }));
      const api = new HeldRules();
      api.rows.set(A, 'account rule');
      const { cloud, sign } = fakeCloud();
      const k = new RuleKeeper(store(s), cloud, api);
      sign(A);
      api.next();
      await flush();
      expect([k.source(), k.offer()]).toEqual(['account rule', null]);
    }
  });
});

describe('R5.1-7: "Delete my data" stays deleted', () => {
  it('(a) another device’s copy, known to be held by the account, is dropped when the account has no rule, never saved back', async () => {
    const s = new FakeStorage();
    // This device saved "Ann rule" to the account before (held), then the account's rule was deleted elsewhere.
    s.map.set(ruleKey(A), JSON.stringify({ source: 'Ann rule', held: 'Ann rule' }));
    const api = new HeldRules();
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    expect(api.next()).toBe(`load ${A}`);
    await flush();
    expect(api.waiting).toHaveLength(0);
    expect(api.rows.has(A)).toBe(false);
    expect(k.source()).toBe(STARTER_RULE);
    expect(s.map.has(ruleKey(A))).toBe(false);
  });

  it('(a) a copy never saved (no mark) is still saved to an empty account, and so is the signed-out rule', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'never saved' }));
    const api = new HeldRules();
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    expect(api.next()).toBe(`save ${A}`);
    await flush();
    expect(api.rows.get(A)).toBe('never saved');
    expect(JSON.parse(s.map.get(ruleKey(A)) ?? '')).toEqual({ source: 'never saved', held: 'never saved' });
    // The signed-out rule moved at sign-in, onto a stale mark: it is the visitor's own work, saved.
    const s2 = new FakeStorage();
    s2.map.set(RULE_KEY, JSON.stringify({ source: 'signed-out work' }));
    s2.map.set(ruleKey(B), JSON.stringify({ source: 'old', held: 'old' }));
    const api2 = new HeldRules();
    const { cloud, sign } = fakeCloud();
    new RuleKeeper(store(s2), cloud, api2);
    sign(B);
    api2.next();
    await flush();
    expect(api2.next()).toBe(`save ${B}`);
    await flush();
    expect(api2.rows.get(B)).toBe('signed-out work');
    void k;
  });

  it('(b) a save already out when the delete starts is waited for, and none starts until the delete is answered', async () => {
    const s = new FakeStorage();
    const api = new HeldRules();
    api.rows.set(A, 'Ann rule');
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    k.set('edited');
    void k.save();
    const order: string[] = [];
    const deleting = k.whileDeleting(async () => {
      order.push('delete');
      api.rows.delete(A);
      return 'deleted';
    });
    await flush();
    expect(order).toEqual([]);
    // Saves asked for during the delete start nothing.
    await k.save();
    expect(api.next()).toBe(`save ${A}`);
    await flush();
    expect(await deleting).toBe('deleted');
    expect(order).toEqual(['delete']);
    expect(api.waiting).toHaveLength(0);
    expect(api.rows.has(A)).toBe(false);
    // After the delete, a save goes again.
    void k.save();
    expect(api.next()).toBe(`save ${A}`);
  });
});

describe('R5.1-8: newer work after a reload', () => {
  it('stays shown and is saved when the account still holds what this browser last saw; offered with true words when the account changed too', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'newer work', held: 'saved before' }));
    const api = new HeldRules();
    api.rows.set(A, 'saved before');
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    expect([k.source(), k.offer()]).toEqual(['newer work', null]);
    expect(api.next()).toBe(`save ${A}`);
    await flush();
    expect(api.rows.get(A)).toBe('newer work');
    const s2 = new FakeStorage();
    s2.map.set(ruleKey(A), JSON.stringify({ source: 'newer work', held: 'saved before' }));
    const api2 = new HeldRules();
    api2.rows.set(A, 'changed elsewhere');
    const k2 = new RuleKeeper(store(s2), fakeCloud(A).cloud, api2);
    api2.next();
    await flush();
    expect([k2.source(), k2.offer(), k2.offerWhy()]).toEqual(['changed elsewhere', 'newer work', 'unsaved']);
    expect(api2.waiting).toHaveLength(0);
  });
});

describe('R5.1-9: storage that can be read but not written', () => {
  it('the newer rule in the page’s copy wins over the older stored one, and is what a save sends', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'old', held: 'old' }));
    const api = new HeldRules();
    api.rows.set(A, 'old');
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    s.readOnly = true;
    k.set('new');
    expect(k.source()).toBe('new');
    void k.save();
    api.next();
    await flush();
    expect(api.rows.get(A)).toBe('new');
    expect(k.source()).toBe('new');
    // A removal storage refused is not undone by the stored value either.
    const blocked = new FakeStorage();
    blocked.map.set(RULE_KEY, JSON.stringify({ source: 'stored' }));
    const k2 = new RuleKeeper(store(blocked), fakeCloud().cloud, null);
    blocked.removeItem = () => {
      throw new Error('blocked');
    };
    k2.clearDevice();
    expect(k2.source()).toBe(STARTER_RULE);
  });
});

describe('M5 review round 2, carried to M6: R5.2-3 and R5.2-4', () => {
  it('R5.2-3: "Delete my data" waits for every save that is out, so an older save answering last makes no row again', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'v1', held: 'v1' }));
    const api = new HeldRules();
    api.rows.set(A, 'v1');
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    k.set('v2');
    void k.save();
    k.set('v3');
    void k.save();
    const order: string[] = [];
    const deleting = k.whileDeleting(async () => {
      order.push('delete');
      api.rows.delete(A);
      return 'deleted';
    });
    // The newer save answers first: the delete still waits for the older.
    expect(api.nextAt(1)).toBe(`save ${A}`);
    await flush();
    expect(order).toEqual([]);
    expect(api.next()).toBe(`save ${A}`);
    await flush();
    expect(await deleting).toBe('deleted');
    expect(api.rows.has(A)).toBe(false);
  });

  it('R5.2-4: when the account’s rule was deleted elsewhere, newer work typed here is kept and said so, saved only by the player, never by a read', async () => {
    const s = new FakeStorage();
    s.map.set(ruleKey(A), JSON.stringify({ source: 'new work', held: 'old' }));
    const api = new HeldRules();
    const k = new RuleKeeper(store(s), fakeCloud(A).cloud, api);
    api.next();
    await flush();
    expect(k.source()).toBe('new work');
    expect(k.deletedElsewhere()).toBe(true);
    expect(api.waiting).toHaveLength(0);
    // A second read (a reload) saves nothing either.
    void k.load();
    api.next();
    await flush();
    expect(api.waiting).toHaveLength(0);
    expect(k.deletedElsewhere()).toBe(true);
    // The player's save (Run, or leaving the editor) saves it, and the words go.
    void k.save();
    api.next();
    await flush();
    expect(api.rows.get(A)).toBe('new work');
    expect(k.deletedElsewhere()).toBe(false);
    // The nearest case: a copy that held only the account's text is dropped, as R5.1-7 says.
    const s2 = new FakeStorage();
    s2.map.set(ruleKey(A), JSON.stringify({ source: 'old', held: 'old' }));
    const api2 = new HeldRules();
    const k2 = new RuleKeeper(store(s2), fakeCloud(A).cloud, api2);
    api2.next();
    await flush();
    expect(k2.source()).toBe(STARTER_RULE);
    expect(k2.deletedElsewhere()).toBe(false);
    expect(s2.map.has(ruleKey(A))).toBe(false);
  });
});
