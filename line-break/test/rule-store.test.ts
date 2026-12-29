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
    // B's load fails, and is said; a save started for B finishing after B left changes nothing.
    api.next(true);
    await flush();
    expect(k.status()).toBe('unloaded');
    k.set('Bob’s');
    const saving = k.save();
    sign(null);
    api.next(true);
    await saving;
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
    sign(A);
    expect(s.map.has(RECORDED_KEY)).toBe(false);
  });
});
