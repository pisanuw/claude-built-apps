// @vitest-environment jsdom
/**
 * Ann's page hears that Bob has signed in in this browser, and becomes his. Whatever Ann had running then ends without
 * another request, and nothing she had drawn or typed is shown, saved or sent for him: after each of her requests his
 * page must be the page he gets on a fresh visit, down to its fields, and only its own reads may go out. Like
 * test/session-moved.test.ts, it imports nothing of the fix.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANN, BOB, RAW, shopId } from './fake-host';
import { $, FLOWS, hears, host, openAs, quiet, ready, screen, text, TWO_LINKS, type } from './page-flows';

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

const flow = (name: string) => {
  const f = FLOWS.find((x) => x.name === name);
  if (!f) throw new Error(name);
  return f;
};

describe.each(FLOWS)('$name', (f) => {
  it('ends when the page hears of Bob after any of its requests: his page, his rows and nothing more', async () => {
    const n = await ready(f);
    f.press();
    await quiet();
    const all = host.sent.slice(n);
    const last = all.map((s) => !s.startsWith('GET')).lastIndexOf(true);
    // Most presses read again at their end what every other press reads; these three read more than one card.
    const whole = ['seed check, password kept', 'forget the seed inbox', 'disconnect the shop', "look for an earlier canary's email"].includes(f.name);
    for (let k = 0; k <= (whole ? all.length - 1 : Math.min(Math.max(last, 0) + 1, all.length - 1)); k += 1) {
      const m = await ready(f);
      const bobs = host.kept(BOB);
      let heard = 0;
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

describe('a press of hers before her shop is loaded', () => {
  it.each(['save the shop', 'check a pasted email'])('%s: nothing of it reaches his account when the page becomes his before her shop is in', async (name) => {
    const f = flow(name);
    let bobs = '';
    await openAs(ANN, [], undefined, () => {
      bobs = host.kept(BOB);
      host.after = async (i) => {
        if (i !== 0) return;
        void f.before?.();
        f.press();
        await new Promise((r) => setTimeout(r, 30));
        await hears(BOB);
        await new Promise((r) => setTimeout(r, 30));
      };
    });
    await quiet(200);
    expect(host.sent.filter((s) => s.endsWith(' as Bob')).sort()).toEqual(reads);
    expect(host.kept(BOB)).toBe(bobs);
    expect(screen()).toBe(fresh);
  });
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
    const emptied = [$('#eml-file'), $('#orders-file')].map((e) => {
      const set = vi.fn();
      Object.defineProperty(e, 'value', { set, get: () => '', configurable: true });
      return set;
    });
    let atOnce = 'not seen';
    let seedCard: unknown;
    expect($('#seed-forget').hidden).toBe(false);
    host.after = (_i, request) => {
      if (request !== 'GET shops as Bob') return;
      atOnce = screen();
      seedCard = { forget: $('#seed-forget').hidden, last: text('#seed-last'), hint: text('#seed-password-hint') };
    };
    await hears(BOB);
    // At once, before his rows are in.
    expect(atOnce).toContain('Canary orders from Shopify');
    expect(atOnce).not.toMatch(/Ann|shpss_|abcdefghijklmnop|Meadow Cardigan/);
    expect(seedCard).toEqual({ forget: true, last: '', hint: 'Spaces are fine. Never your normal Google password.' });
    for (const set of emptied) expect(set).toHaveBeenCalledWith('');
    await quiet();
    expect(screen()).toBe(fresh);
  });

  it('a button drawn for her, pressed as the page changes, does nothing for him', async () => {
    const buttons = ['[data-view]', '[data-delete]', '[data-view-scan]', '[data-delete-scan]', '[data-look]', '#set-baseline', '.others button'];
    await openAs(ANN);
    type('#eml-paste', TWO_LINKS);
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
    // Hers, which of its requests is held, his, and his button.
    ['check a pasted email', 0, 'check a pasted email', '#run-check'],
    ['test another link', 0, 'check a pasted email', '#run-check'],
    ['scan an orders file', 0, 'scan an orders file', '#run-scan'],
    ['scan orders from Shopify', 0, 'scan orders from Shopify', '#shopify-scan'],
    ['scan orders from Shopify', 1, 'scan an orders file', '#run-scan'],
    ['seed check, password kept', 0, 'seed check, password kept', '#seed-check'],
    ['place a canary, its email arrives', 0, 'place a canary, its email arrives', '#canary-place'],
    ['place a canary, its email arrives', 0, 'find a product', '#canary-place'],
    ['connect the shop', 0, 'find a product', '#shopify-connect'],
    ['find a product', 0, 'place a canary, its email arrives', '#canary-place'],
    ['save the schedule', 0, 'save the schedule', '#sched-save'],
  ])('%s, held at request %i; then his %s: it goes out at once, and the end of hers does not free it', async (name, at, his, button) => {
    const f = flow(name);
    const g = flow(his);
    const n = await ready(f);
    let release = () => undefined as void;
    const held = new Promise<void>((r) => (release = r));
    let bobsOut = -1;
    let letBob = () => undefined as void;
    const bobHeld = new Promise<void>((r) => (letBob = r));
    const open = host.open;
    Object.defineProperty(host, 'open', { get: () => open, set: () => undefined, configurable: true });
    host.after = (i) => (i === n + at ? held : i === bobsOut ? bobHeld : undefined);
    f.press();
    await quiet();
    expect(host.sent).toHaveLength(n + at + 1);
    await hears(BOB);
    await quiet();
    host.found = g.found ?? false;
    await g.before?.();
    bobsOut = host.sent.length;
    g.press();
    await quiet();
    expect(host.sent).toHaveLength(bobsOut + 1);
    expect(host.sent[bobsOut]).toMatch(/ as Bob$/);
    const words = text(g.says);
    release();
    await quiet();
    expect(text(g.says)).toBe(words);
    if (his !== 'find a product') expect($<HTMLButtonElement>(button).disabled).toBe(true);
    g.press();
    await quiet();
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

describe('what her browser was still working out', () => {
  /** Ann presses, `hold` keeps the browser busy, the page hears of Bob, and only then the work ends or fails. */
  async function slow(name: string, hold: (wait: Promise<void>) => void, fails: boolean) {
    const f = flow(name);
    const n = await ready(f);
    let end = () => undefined as void;
    hold(new Promise<void>((done, fail) => (end = () => (fails ? fail(new Error('no')) : done()))));
    f.press();
    await quiet();
    const bobs = host.kept(BOB);
    const heard = host.sent.length;
    expect(heard).toBeLessThanOrEqual(n + 1);
    await hears(BOB);
    await quiet();
    end();
    await quiet();
    expect(host.sent.slice(heard).sort()).toEqual(reads);
    expect(host.kept(BOB)).toBe(bobs);
    expect(screen()).toBe(fresh);
  }
  const slowFile = (sel: string) => (wait: Promise<void>) => {
    const f = $<HTMLInputElement>(sel).files![0];
    const read = f.arrayBuffer.bind(f);
    Object.defineProperty(f, 'arrayBuffer', { value: () => wait.then(read) });
  };
  const slowHash = (wait: Promise<void>) => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (a, d) => wait.then(() => digest(a, d)));
  };

  it.each([['it ends', false], ['it fails', true]])('a file, a fingerprint: once %s, nothing is checked, scanned or said for him', async (_how, fails) => {
    await slow('check an email file', (w) => slowFile('#eml-file')(w), fails);
    await slow('scan an orders file', (w) => slowFile('#orders-file')(w), fails);
    await slow('scan an orders file', slowHash, fails);
    vi.restoreAllMocks();
    await slow('scan orders from Shopify', slowHash, fails);
  }, 20_000);

  it.each([['that is', false], ['that turns out not to be one,', true]])('an email %s still being read leaves nothing on his page, and does not suggest its sender in his seed inbox', async (_how, fails) => {
    let end = () => undefined as void;
    const wait = new Promise<void>((r) => (end = r));
    let hold = false;
    vi.doMock('../src/core/email', async (original) => {
      const real = await original<typeof import('../src/core/email')>();
      return { ...real, analyseEmail: async (raw: string) => {
        if (!hold) return real.analyseEmail(raw);
        await wait;
        return real.analyseEmail(fails ? '' : raw);
      } };
    });
    try {
      await ready(flow('check a pasted email'));
      host.rows.seed_inboxes = host.rows.seed_inboxes.filter((r) => r.user_id === ANN);
      hold = true;
      flow('check a pasted email').press();
      await quiet();
      await hears(BOB);
      await quiet();
      $('[data-view]').click();
      await quiet();
      end();
      await quiet();
      expect(text('#result')).toContain('Bob check');
      expect(text('#check-status')).toBe('');
      $('#seed-forget').click(); // reads the seed inbox again, and would fill in the sender
      await quiet();
      expect($<HTMLInputElement>('#seed-sender').value).toBe('');
    } finally {
      vi.doUnmock('../src/core/email');
    }
  });
});

describe('her seed inbox card, waiting to hear whether passwords can be kept', () => {
  it('does not read on for him', async () => {
    const f = flow('seed check, password kept');
    const n = await ready(f);
    let end = () => undefined as void;
    host.health = new Promise<void>((r) => (end = r));
    f.press();
    await quiet();
    expect(host.sent.slice(n)).toEqual(['POST /api/seed-check as Ann']);
    await hears(BOB);
    await quiet();
    end();
    await quiet();
    expect(host.sent.slice(n + 1).sort()).toEqual(reads);
    expect(screen()).toBe(fresh);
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

  it('a wait for the next look that is running as the page becomes his ends without a word', async () => {
    const f = flow('place a canary, its email arrives');
    await ready(f);
    host.placedAgoMs = 44_000; // the first look comes 45 s after the order: in about a second
    f.press();
    await quiet();
    expect(text('#shopify-status')).toContain('Looking for its download email');
    const n = host.sent.length;
    await hears(BOB);
    await quiet();
    await new Promise((r) => setTimeout(r, 1200));
    expect(host.sent.slice(n).sort()).toEqual(reads);
    expect(screen()).toBe(fresh);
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
    expect(host.sent.slice(n).sort()).toEqual(reads);
    // His own search is out when the sample gives up.
    type('#canary-product', 'Fox');
    await quiet();
    let answer = () => undefined as void;
    const open = host.open;
    Object.defineProperty(host, 'open', { get: () => open, set: () => undefined, configurable: true });
    const m = host.sent.length;
    host.after = () => new Promise<void>((r) => (answer = r));
    $('#canary-find').click();
    free();
    await quiet();
    $('#canary-find').click();
    await quiet();
    expect(host.sent.slice(m)).toEqual(['POST /api/shopify/products as Bob']);
    host.after = null;
    answer();
    await quiet();
    expect(text('#shopify-status')).toContain('1 product variant found.');
    expect(host.kept(BOB)).toBe(bobs);
    expect(text('#result')).toBe('');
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
