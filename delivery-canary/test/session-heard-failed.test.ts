// @vitest-environment jsdom
/**
 * As test/session-heard.test.ts (a file of its own so that the two run side by side), for presses that go wrong as the
 * page becomes Bob's: the server answers Ann's request with an error, or the page is still refusing it. Neither leaves
 * a word of hers on his page.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOB, sessionOf } from './fake-host';
import { FLOWS, hears, host, late, openAs, quiet, ready, screen, signIn } from './page-flows';

let fresh = '';
/** What a fresh page of Bob's reads. */
let reads: string[] = [];
beforeAll(async () => {
  await openAs(BOB);
  fresh = screen();
  reads = [...host.sent].sort();
  expect(fresh).toContain('Bob shop');
}, 30_000);

/** Where the page put the keyboard focus. */
const focused: string[] = [];
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
    focused.push(this.id);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(FLOWS)('$name', (f) => {
  it('ends when the page hears of Bob after any of its requests and the request fails: his page, his rows and nothing more', async () => {
    const n = await ready(f);
    f.press();
    await quiet();
    const all = host.sent.slice(n);
    const last = all.map((s) => !s.startsWith('GET')).lastIndexOf(true);
    for (let k = 0; k <= Math.min(Math.max(last, 0) + 1, all.length - 1); k += 1) {
      const m = await ready(f);
      const bobs = host.kept(BOB);
      let heard = 0;
      host.breaks = m + k;
      host.after = async (i) => {
        if (i !== m + k) return;
        heard = host.sent.length;
        await hears(BOB);
        focused.length = 0;
      };
      f.press();
      await quiet();
      expect(focused, `after ${all[k]}`).toEqual([]);
      expect(host.sent.slice(heard).sort(), `after ${all[k]}`).toEqual(reads);
      expect(host.kept(BOB)).toBe(bobs);
      expect(screen(), `after ${all[k]}`).toBe(fresh);
    }
  }, 60_000);

  it('ends as quietly when its next request was being refused as the page heard of him', async () => {
    const n = await ready(f);
    f.press();
    await quiet();
    const all = host.sent.slice(n);
    const last = all.map((s) => !s.startsWith('GET')).lastIndexOf(true);
    for (let k = -1; k <= Math.min(Math.max(last, 0), all.length - 2); k += 1) {
      const m = await ready(f);
      // Long enough for the page to hear of him before it gives up on her session.
      late.ms = 8;
      if (k < 0) signIn(sessionOf(BOB));
      host.after = (i) => void (i === m + k && signIn(sessionOf(BOB)));
      f.press();
      for (let i = 0; i < 400 && host.sent.length <= m + k; i += 1) await new Promise((r) => setTimeout(r, 1));
      await new Promise((r) => setTimeout(r, 15));
      const heard = host.sent.length;
      await hears(BOB);
      await quiet(250);
      expect(host.sent.slice(heard).sort(), `after ${all[k] ?? 'the press'}`).toEqual(reads);
      expect(screen(), `after ${all[k] ?? 'the press'}`).toBe(fresh);
    }
  }, 60_000);
});
