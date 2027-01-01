// @vitest-environment jsdom
/**
 * Ann's page hears that Bob has signed in in this browser, and becomes his. Whatever Ann had running then ends without
 * another request, and nothing she had drawn or typed is shown, saved or sent for him: after each of her requests his
 * page must be the page he gets on a fresh visit, down to its fields, and only its own reads may go out. Like
 * test/session-moved.test.ts, it imports nothing of the fix.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ANN, BOB, RAW, sessionOf, shopId } from './fake-host';
import { $, FLOWS, hears, host, late, openAs, quiet, ready, screen, signIn, text, type } from './page-flows';

let fresh = '';
/** What a fresh page of Bob's reads. */
let reads: string[] = [];
beforeAll(async () => {
  await openAs(BOB);
  fresh = screen();
  reads = [...host.sent].sort();
  expect(fresh).toContain('Bob shop');
}, 30_000);

const flow = (name: string) => {
  const f = FLOWS.find((x) => x.name === name);
  if (!f) throw new Error(name);
  return f;
};

describe.each(FLOWS)('$name', (f) => {
  it.each(['answered', 'refused by the server'])('ends when the page hears of Bob after any of its requests (%s): his page, his rows and nothing more', async (how) => {
    const n = await ready(f);
    f.press();
    await quiet();
    const all = host.sent.slice(n);
    const last = all.map((s) => !s.startsWith('GET')).lastIndexOf(true);
    // Most presses read again at their end what every other press reads; these three read more than one card.
    const whole = how === 'answered' && ['seed check, password kept', 'forget the seed inbox', 'disconnect the shop', "look for an earlier canary's email"].includes(f.name);
    for (let k = 0; k <= (whole ? all.length - 1 : Math.min(Math.max(last, 0) + 1, all.length - 1)); k += 1) {
      const m = await ready(f);
      const bobs = host.kept(BOB);
      let heard = 0;
      if (how !== 'answered') host.breaks = m + k;
      host.after = async (i) => {
        if (i !== m + k) return;
        heard = host.sent.length;
        await hears(BOB);
      };
      f.press();
      await quiet();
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

describe('her page while it is still loading', () => {
  it.each(['answered', 'refused by the server'])('becomes his whichever of its reads is out (%s)', async (how) => {
    for (let k = 0; k < reads.length; k += 1) {
      let heard = 0;
      await openAs(ANN, [], undefined, () => {
        if (how !== 'answered') host.breaks = k;
        host.after = async (i) => {
          if (i !== k) return;
          await hears(BOB);
          heard = host.sent.length;
          // Her answer comes long after all of his.
          const open = host.open;
          Object.defineProperty(host, 'open', { get: () => open - 1, set: () => undefined, configurable: true });
          await new Promise((r) => setTimeout(r, 120));
        };
      });
      await quiet(200);
      expect(heard).toBeGreaterThan(k);
      expect(host.sent.filter((s) => s.endsWith(' as Bob')).sort(), `read ${k}`).toEqual(reads);
      expect(screen(), `read ${k}`).toBe(fresh);
    }
  }, 60_000);
});

describe('what Ann left open', () => {
  it('everything typed and drawn is gone from his page, her pasted email and her secrets too', async () => {
    await ready(flow('connect the shop'));
    type('#seed-password', 'abcdefghijklmnop');
    type('#shop-name', 'Ann renamed');
    type('#eml-paste', RAW);
    $<HTMLInputElement>('input[name="placement"][value="spam"]').checked = true;
    flow('check a pasted email').press();
    await quiet();
    $('[data-view-scan]').click();
    await quiet();
    expect(text('#scan-result')).toContain('Ann orders.csv');
    await hears(BOB);
    // At once, before his rows are in.
    expect(screen()).not.toMatch(/Ann|shpss_|abcdefghijklmnop|Meadow Cardigan/);
    await quiet();
    expect(screen()).toBe(fresh);
  });

  it('a button drawn for her, pressed as the page changes, does nothing for him', async () => {
    const buttons = ['[data-view]', '[data-delete]', '[data-view-scan]', '[data-delete-scan]', '[data-look]', '#set-baseline', '.others button'];
    await openAs(ANN);
    // A second link that may be the download, so that the result offers to test it.
    type('#eml-paste', RAW.replaceAll('Shop new arrivals', 'Download the chart').replaceAll('https://juniperstitch.example/collections/new', 'https://files.juniperstitch.example/d/abc/chart.pdf'));
    flow('check a pasted email').press();
    await quiet();
    const hers = buttons.map((b) => $(b));
    const before = [host.kept(ANN), host.kept(BOB)];
    const n = host.sent.length;
    await hears(BOB);
    await quiet();
    for (const b of hers) b.click();
    await quiet();
    expect(host.sent.slice(n).sort()).toEqual(reads);
    expect([host.kept(ANN), host.kept(BOB)]).toEqual(before);
    expect(screen()).toBe(fresh);
    // And while he has a check of his own on the page.
    type('#eml-paste', RAW);
    flow('check a pasted email').press();
    await quiet();
    const his = host.sent.length;
    for (const b of hers.slice(-2)) b.click();
    await quiet();
    expect(host.sent.slice(his)).toEqual([]);
  }, 20_000);
});

describe("Bob's own presses while an answer to Ann is still out", () => {
  it('what he types stays when her answer comes, and his buttons are free', async () => {
    const f = flow('connect the shop');
    const n = await ready(f);
    type('#seed-password', 'abcdefghijklmnop');
    host.after = async (i) => {
      if (i !== n) return;
      await hears(BOB);
      await quiet();
      type('#shopify-client-secret', 'his-secret');
      type('#seed-password', 'his-password');
      expect($<HTMLButtonElement>('#canary-place').disabled).toBe(false);
      expect($<HTMLButtonElement>('#shopify-connect').disabled).toBe(false);
    };
    // Waiting for its own answer inside the answer would never end: only the other requests are counted here.
    const open = host.open;
    Object.defineProperty(host, 'open', { get: () => open, set: () => undefined, configurable: true });
    f.press();
    await quiet(400);
    expect(host.sent[n]).toBe('POST /api/shopify/connect as Ann');
    expect($<HTMLInputElement>('#shopify-client-secret').value).toBe('his-secret');
    expect($<HTMLInputElement>('#seed-password').value).toBe('his-password');
    expect(text('#shopify-status')).toBe('');
  });

  it.each([
    ['check a pasted email', '#run-check'],
    ['scan an orders file', '#run-scan'],
    ['seed check, password kept', '#seed-check'],
    ['place a canary, its email arrives', '#canary-place'],
    ['save the schedule', '#sched-save'],
    ['connect the shop', '#shopify-connect'],
  ])('%s: his own press goes out at once, and the end of hers does not free his button', async (name, button) => {
    const f = flow(name);
    const n = await ready(f);
    let release = () => undefined as void;
    const held = new Promise<void>((r) => (release = r));
    let bobsOut = -1;
    let letBob = () => undefined as void;
    const bobHeld = new Promise<void>((r) => (letBob = r));
    const open = host.open;
    Object.defineProperty(host, 'open', { get: () => open, set: () => undefined, configurable: true });
    host.after = (i) => (i === n ? held : i === bobsOut ? bobHeld : undefined);
    f.press();
    await quiet();
    await hears(BOB);
    await quiet();
    await f.before?.();
    bobsOut = host.sent.length;
    f.press();
    await quiet();
    expect(host.sent[bobsOut]).toBe(host.sent[n].replace('as Ann', 'as Bob'));
    const words = text(f.says);
    release();
    await quiet();
    expect(text(f.says)).toBe(words);
    expect($<HTMLButtonElement>(button).disabled).toBe(true);
    expect(host.sent).toHaveLength(bobsOut + 1);
    letBob();
    await quiet();
    expect($<HTMLButtonElement>(button).disabled).toBe(false);
    expect(host.sent.slice(bobsOut).every((s) => s.endsWith('as Bob'))).toBe(true);
  }, 20_000);

  it('a press before his shop is loaded waits for it: his shop is saved, not a second one or hers', async () => {
    await openAs(ANN);
    host.after = async (_i, request) => {
      if (request !== 'GET shops as Bob') return;
      host.after = null;
      type('#shop-name', 'Bob renamed');
      $('#save-shop').click();
      type('#eml-paste', RAW);
      flow('check a pasted email').press();
      await new Promise((r) => setTimeout(r, 30));
    };
    await hears(BOB);
    await quiet();
    expect(host.rows.shops.map((s) => [s.id, s.name])).toEqual([[shopId(ANN), 'Ann shop'], [shopId(BOB), 'Bob renamed']]);
    expect(host.rows.checks.filter((c) => c.user_id === BOB).map((c) => c.shop_id)).toEqual([shopId(BOB), shopId(BOB)]);
  });
});

describe('sign-out and sign-in of the same person', () => {
  it('a wait that Ann left by signing out does not go on when she is back', async () => {
    const f = flow('place a canary, no email');
    const n = await ready(f);
    let heard = 0;
    host.after = async (i) => {
      if (i !== n + 4) return; // the first look
      await hears(null);
      await quiet();
      heard = host.sent.length;
      await hears(ANN);
    };
    const open = host.open;
    Object.defineProperty(host, 'open', { get: () => open, set: () => undefined, configurable: true });
    f.press();
    await quiet(500);
    expect(host.sent[n + 4]).toBe('POST /api/seed-check as Ann');
    expect(host.sent.slice(heard).filter((s) => !s.startsWith('GET'))).toEqual([]);
    expect(text('#shopify-status')).toBe('');
  });

  it('a sample the visitor asked for while a check was running is not run in the account they sign in to', async () => {
    await openAs(ANN, [], null);
    await hears(BOB);
    await quiet();
    await hears(null);
    await quiet();
    let free = () => undefined as void;
    const held = new Promise<void>((r) => (free = r));
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/sample/')) {
        await held;
        return new Response('pdf', { headers: { 'content-type': 'application/pdf' } });
      }
      return host.fetch(input, init);
    });
    $('#run-sample').click();
    await quiet();
    $('#canary-sample').click();
    await quiet();
    const n = host.sent.length;
    const bobs = host.kept(BOB);
    await hears(BOB);
    await quiet();
    free();
    await quiet();
    expect(host.sent.slice(n).sort()).toEqual(reads);
    expect(host.kept(BOB)).toBe(bobs);
    spy.mockRestore();
  });

  it('a visitor who signs in keeps the email they pasted', async () => {
    await openAs(ANN, [], null);
    type('#eml-paste', RAW);
    await hears(BOB);
    await quiet();
    expect($<HTMLTextAreaElement>('#eml-paste').value).toContain('Meadow Cardigan');
    expect(text('#save-note')).toBe('Saved to your account.');
  });
});
