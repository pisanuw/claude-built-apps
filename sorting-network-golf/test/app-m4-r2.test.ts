// @vitest-environment jsdom
// Milestone 4, fix after APPROVE: R4.2-1 (AC-27). A read that works must not hide the note while writes fail.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEY, type StorageLike } from '../src/core/progress';
import { RESET_ELSEWHERE } from '../src/ui/app';
import { pairs } from './helpers';
import { openPage, type Page } from './app-helpers';

function addAll(p: Page, text: string) {
  for (const [a, b] of pairs(text)) {
    p.wireButton(a + 1).click();
    p.wireButton(b + 1).click();
  }
}
const NOTE = 'Progress is not being saved in this browser.';
const noteShown = (p: Page) => !p.$('.storage-note').hidden && p.text('.storage-note') === NOTE;
const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
};

/** Storage that reads (and removes) but cannot write, as with a full quota; what it holds can be set by another tab. */
function readsOnly() {
  const held = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => held.get(k) ?? null,
    setItem: () => {
      throw new DOMException('full', 'QuotaExceededError');
    },
    removeItem: (k) => void held.delete(k),
  };
  return { held, storage: () => storage };
}

beforeEach(() => {
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: () => Promise.resolve() }, configurable: true });
});
afterEach(() => vi.restoreAllMocks());

describe('R4.2-1: the AC-27 note stays while saves fail', () => {
  it('the finding\'s case: after "Copy link", choosing a wire, Escape, and "How it works" and back keep the note', async () => {
    const { storage } = readsOnly();
    const p = await openPage('#/hole/1', undefined, { storage });
    addAll(p, '12');
    expect(noteShown(p)).toBe(true);
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    expect(p.text('.copy-status')).toBe('Link copied.');
    expect(noteShown(p)).toBe(true);
    // Steps that draw and do not save: a wire chosen (here refused, the hole is solved), Escape, "How it works" and back.
    p.wireButton(1).click();
    expect(noteShown(p)).toBe(true);
    p.key(p.$('.board'), 'Escape');
    expect(noteShown(p)).toBe(true);
    await p.go('#/how');
    await p.go('#/hole/1');
    expect(noteShown(p)).toBe(true);
    // The next change saves, and fails again.
    await p.go('#/hole/2');
    addAll(p, '12');
    expect(noteShown(p)).toBe(true);
  });

  it('the other half: another tab\'s Reset heard (the key removed) keeps the note', async () => {
    const { held, storage } = readsOnly();
    held.set(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'e', last: 3, holes: { '3': { network: '12' } } }));
    const p = await openPage('#/hole/3', undefined, { storage });
    addAll(p, '34');
    expect(noteShown(p)).toBe(true);
    held.delete(STORAGE_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: null }));
    expect(p.live()).toBe(RESET_ELSEWHERE);
    expect(p.network()).toBe('');
    expect(noteShown(p)).toBe(true);
    p.wireButton(1).click();
    expect(noteShown(p)).toBe(true);
  });

  it('another form: "Copy link" whose fresh read takes in another tab\'s save, and a save heard by the storage event, keep the note', async () => {
    const { held, storage } = readsOnly();
    held.set(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'e', last: 1, holes: {} }));
    const p = await openPage('#/hole/1', undefined, { storage });
    addAll(p, '12');
    expect(noteShown(p)).toBe(true);
    // The reads still work, so what is read is still taken in (only a failed read is not trusted).
    held.set(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'e', last: 1, holes: { '2': { network: '', best: '122312' } } }));
    p.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    expect(noteShown(p)).toBe(true);
    expect(p.text('.totals')).toBe('2 of 7 holes, at par');
    const other = JSON.stringify({ version: 1, epoch: 'e', last: 1, holes: { '2': { network: '1223', best: '122312' } } });
    held.set(STORAGE_KEY, other);
    // The event's own value is older than the store's (another epoch would read as a Reset): the store is read.
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: JSON.stringify({ version: 1, epoch: 'older', last: 1, holes: {} }) }));
    expect(p.live()).not.toBe(RESET_ELSEWHERE);
    expect(noteShown(p)).toBe(true);
    p.wireButton(1).click();
    expect(noteShown(p)).toBe(true);
    await p.go('#/hole/2');
    expect(p.network()).toBe('1-2 2-3');
    // A change after another tab's save: its best is taken in at the read before the (failing) write.
    held.set(STORAGE_KEY, JSON.stringify({ version: 1, epoch: 'e', last: 1, holes: { '2': { network: '1223', best: '122312' }, '3': { network: '', best: '1234132423' } } }));
    addAll(p, '12');
    expect(p.text('.totals')).toBe('3 of 7 holes, at par');
    expect(noteShown(p)).toBe(true);
  });

  it('the nearest cases the old code got right: no note before the first save, none with a working store after "Copy link"', async () => {
    const { storage } = readsOnly();
    const p = await openPage('#/hole/1', undefined, { storage });
    p.wireButton(1).click();
    expect(p.$('.storage-note').hidden).toBe(true);
    const q = await openPage('#/hole/1');
    addAll(q, '12');
    q.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    q.wireButton(1).click();
    expect(q.$('.storage-note').hidden).toBe(true);
    expect(localStorage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('a store whose writes work again clears the note at the next save; one whose every access throws keeps it', async () => {
    let quota = true;
    const held = new Map<string, string>();
    const storage = (): StorageLike => ({
      getItem: (k) => held.get(k) ?? null,
      setItem: (k, v) => {
        if (quota) throw new DOMException('full', 'QuotaExceededError');
        held.set(k, v);
      },
      removeItem: (k) => void held.delete(k),
    });
    const p = await openPage('#/hole/3', undefined, { storage });
    addAll(p, '12');
    expect(noteShown(p)).toBe(true);
    quota = false;
    addAll(p, '34');
    expect(p.$('.storage-note').hidden).toBe(true);
    expect(JSON.parse(held.get(STORAGE_KEY)!).holes['3'].network).toBe('1234');

    const blocked = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    const b = await openPage('#/hole/1', undefined, { storage: blocked });
    expect(noteShown(b)).toBe(true);
    addAll(b, '12');
    b.$<HTMLButtonElement>('button.copy-link').click();
    await settle();
    b.wireButton(1).click();
    expect(noteShown(b)).toBe(true);
  });
});
