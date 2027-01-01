// @vitest-environment jsdom
/**
 * The page has one sign-in client, and its session follows whoever is signed in in this browser. Here Bob signs in in
 * another tab and Ann's page has not heard of it: each press on her page reaches her account or no account, says so,
 * and keeps what she typed. Nothing here imports the fix, so the same file run over the code before it shows each
 * press sent as Bob. What happens once the page hears of Bob is in test/session-heard.test.ts.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ANN, BOB, jwtFor, RAW, sessionOf, shopId } from './fake-host';
import { $, FLOWS, hears, host, openAs, quiet, ready, signIn, text, type } from './page-flows';

const NOT_SENT =
  'This browser could not confirm the sign-in for this account, so the request was not sent. Someone else may have signed in here, and this page may still show the earlier account. Copy anything you typed first, then open Delivery Canary in a new tab to see which account is signed in before you go on.';
const notAnn = () => host.sent.filter((s) => !s.endsWith(' as Ann'));
const flow = (name: string) => {
  const f = FLOWS.find((x) => x.name === name);
  if (!f) throw new Error(name);
  return f;
};
/** Ann presses; Bob signs in elsewhere once the `after`th request of the press has been answered (-1: before it). */
async function cut(name: string, after: number, session: ReturnType<typeof sessionOf> | null = sessionOf(BOB)) {
  const f = flow(name);
  const n = await ready(f);
  if (after < 0) signIn(session);
  host.after = (i) => void (i === n + after && signIn(session));
  f.press();
  await quiet();
  await quiet();
  expect(notAnn()).toEqual([]);
  return { says: text(f.says), sent: host.sent.slice(n) };
}

beforeAll(async () => {
  // The first import of the page's code is the slow one.
  await openAs(ANN);
}, 30_000);

describe.each(FLOWS)('$name', (f) => {
  it('is not sent when Bob has signed in elsewhere: it says so, keeps what was typed, and goes out once Ann is back', async () => {
    const n = await ready(f);
    const rows = [host.kept(ANN), host.kept(BOB)];
    signIn(sessionOf(BOB));
    f.press();
    await quiet();
    expect(host.sent.slice(n)).toEqual([]);
    expect([host.kept(ANN), host.kept(BOB)]).toEqual(rows);
    expect(text(f.says)).toContain(NOT_SENT);
    expect(text('main')).not.toMatch(/reload|refresh the page/i);
    for (const [sel, v] of Object.entries(f.keeps ?? {})) expect($<HTMLInputElement>(sel).value, sel).toBe(v);
    // A second press is refused again, and sends nothing.
    f.press();
    await quiet();
    expect(host.sent.slice(n)).toEqual([]);
    signIn(sessionOf(ANN));
    f.press();
    await quiet();
    expect(host.sent.length).toBeGreaterThan(n);
    expect(notAnn()).toEqual([]);
    expect(host.kept(BOB)).toBe(rows[1]);
    for (const b of ['#run-check', '#run-scan', '#seed-check', '#shopify-connect']) expect($<HTMLButtonElement>(b).disabled, b).toBe(false);
  }, 20_000);

  it('sends nothing more once Bob signs in between two of its requests', async () => {
    const n = await ready(f);
    f.press();
    await quiet();
    const all = host.sent.slice(n);
    // The lists read again at the end are one kind: the first of them stands for the rest.
    const last = all.map((s) => !s.startsWith('GET')).lastIndexOf(true);
    for (let k = 0; k <= Math.min(Math.max(last, 0), all.length - 2); k += 1) {
      const m = await ready(f);
      const bobs = host.kept(BOB);
      let sentThen = 0;
      host.after = (i) => {
        if (i !== m + k) return;
        sentThen = host.sent.length;
        signIn(sessionOf(BOB));
      };
      f.press();
      await quiet();
      await quiet();
      expect(host.sent.slice(sentThen), `after ${all[k]}`).toEqual([]);
      expect(host.kept(BOB)).toBe(bobs);
      if (k < last) expect(text(f.says) + text('#check-status') + text('#orders-status'), `after ${all[k]}`).toContain(NOT_SENT);
    }
  }, 60_000);
});

describe('the other ways in which a session is not hers', () => {
  it.each(['save the schedule', 'save the shop'])('%s: nobody is signed in any more, or her session holds his token', async (name) => {
    const gone = await cut(name, -1, null);
    expect(gone.sent).toEqual([]);
    expect(gone.says).toContain(NOT_SENT);
    const mixed = await cut(name, -1, sessionOf(ANN, 3600, jwtFor(BOB)));
    expect(mixed.sent).toEqual([]);
    expect(mixed.says).toContain(NOT_SENT);
  });

  it.each(['save the schedule', 'delete a check'])('%s: her token is refreshed and the answer is his session', async (name) => {
    const f = flow(name);
    const n = await ready(f);
    const bobs = host.kept(BOB);
    signIn(sessionOf(ANN, 30));
    host.refresh = () => sessionOf(BOB);
    f.press();
    await quiet();
    // The page hears of Bob by the refresh and reads his rows; nothing but reads goes out.
    expect(host.sent.slice(n).filter((s) => !s.startsWith('GET'))).toEqual([]);
    expect(host.kept(BOB)).toBe(bobs);
  });
});

describe('what the page says', () => {
  const NO_SHOP = ' Before that, a shop named "My shop" was saved to your account.';

  it('the secrets: not sent or saved, and the shop made before them is named', async () => {
    expect((await cut('connect the shop', -1)).says).toBe(`${NOT_SENT} The client secret was not sent or saved.`);
    expect(JSON.stringify(localStorage) + JSON.stringify(sessionStorage) + JSON.stringify(host.rows)).not.toContain('shpss_typed_secret');
    const c = await cut('connect the shop, no shop yet', 0);
    expect(c.sent).toEqual(['POST shops as Ann']);
    expect(c.says).toBe(`${NOT_SENT} The client secret was not sent or saved.${NO_SHOP}`);
    expect(host.rows.shops.map((s) => s.name)).toContain('My shop');
    expect((await cut('seed check, password typed, to be kept', -1)).says).toBe(`${NOT_SENT} The app password was not sent or saved.`);
    expect((await cut('seed check, password typed, not kept, no shop yet', 0)).says).toBe(`${NOT_SENT} The app password was not sent or saved.${NO_SHOP}`);
    // No password was typed: nothing is said of one.
    expect((await cut('seed check, password kept', -1)).says).toBe(NOT_SENT);
  }, 20_000);

  it('a check: read, but its link not tested and nothing saved; or tested, and a shop made but the check not saved', async () => {
    const before = await cut('check a pasted email', -1);
    expect(before.says).toBe(`The email was read, but its download link was not tested and the check was not saved. ${NOT_SENT}`);
    expect(text('#result')).toContain('The sign-in for this account could not be confirmed.');
    expect((await cut('check a pasted email', 0)).says).toBe(`Checked, but not saved: ${NOT_SENT}`);
    expect((await cut('check a pasted email, no shop yet', 1)).says).toBe(`Checked, but not saved: ${NOT_SENT}${NO_SHOP}`);
  }, 20_000);

  it('a check is saved but the history cannot be read again', async () => {
    expect((await cut('check a pasted email', 1)).says).toBe('Checked and saved to your history.');
    expect(text('#history')).toBe(`Could not load your history. ${NOT_SENT}`);
  });

  it('a scan whose shop was made before it', async () => {
    const f = { ...flow('scan an orders file'), without: flow('connect the shop, no shop yet').without };
    for (const [k, words] of [[0, 'Could not read your earlier scans: '], [2, 'Scanned, but not saved: ']] as const) {
      const n = await ready(f);
      host.after = (i) => void (i === n + k && signIn(sessionOf(BOB)));
      f.press();
      await quiet();
      expect(text('#orders-status')).toBe(`${words}${NOT_SENT}${NO_SHOP}`);
    }
  }, 20_000);

  it('a canary: not placed; or placed, and its email not looked for, or found and not written down', async () => {
    expect((await cut('place a canary, its email arrives', -1)).says).toBe(`No canary order was placed. ${NOT_SENT}`);
    for (const k of [0, 3]) {
      const c = await cut('place a canary, its email arrives', k);
      expect(c.sent.filter((s) => s.startsWith('POST'))).toEqual(['POST /api/shopify/canary as Ann']);
      expect(c.says, `after request ${k}`).toBe(`Canary #New was placed and is kept in your account, but its email was not looked for. ${NOT_SENT}`);
    }
    // After the second look of a wait that looks six times.
    const later = await cut('place a canary, no email', 5);
    expect(later.sent.filter((s) => s.includes('seed-check'))).toHaveLength(2);
    expect(later.says).toBe(`Canary #New was placed and is kept in your account. Its email had not been found yet, and it was not looked for again. ${NOT_SENT}`);
    const end = await cut('place a canary, no email', 9);
    expect(end.says).toMatch(/^No download email reached the seed inbox within 9 minutes\./);
    expect(end.says.endsWith(` This result was not saved. ${NOT_SENT}`)).toBe(true);
    expect((await cut("look for an earlier canary's email, found", 0)).says).toBe(`The email was found, but the canary could not be updated: ${NOT_SENT}`);
    expect((await cut("look for an earlier canary's email", -1)).says).toBe(`The email of #Ann1 was not looked for this time. ${NOT_SENT}`);
  }, 30_000);

  it('a failed look that cannot be written down either stops there, and the card keeps the connection it shows', async () => {
    const f = flow("look for an earlier canary's email");
    const n = await ready(f);
    host.rows.shops = host.rows.shops.filter((s) => s.id !== shopId(ANN)); // the function then answers with an error
    host.after = (i) => void (i === n && signIn(sessionOf(BOB)));
    f.press();
    await quiet();
    expect(host.sent.slice(n)).toEqual(['POST /api/seed-check as Ann']);
    expect(text(f.says)).toBe('Could not look in the seed inbox: This shop is not yours.');
    expect(text('#canary-list')).toContain('#Ann1');
    expect($('#shopify-connected-box').hidden).toBe(false);
  });

  it('orders read from Shopify: scanned and saved, scanned only, or not scanned', async () => {
    const read = 'Read 1 order from Shopify';
    for (const k of [0, 1]) {
      expect((await cut('scan orders from Shopify', k)).says, `after request ${k}`).toBe(`${read}, but there was no scan: the late orders card says why.`);
      expect(text('#orders-status')).toBe(`Could not read your earlier scans: ${NOT_SENT}`);
      expect(text('#scan-result')).toBe('');
    }
    expect((await cut('scan orders from Shopify', 2)).says).toBe(`${read}. The scan is in the late orders card, but it was not saved: the card says why.`);
    expect(text('#orders-status')).toBe(`Scanned, but not saved: ${NOT_SENT}`);
    expect(text('#scan-result')).toContain('#Ann-late');
    expect((await cut('scan orders from Shopify', 3)).says).toBe(`${read}. The scan is in the late orders card.`);
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValue(new Error('no'));
    await ready(flow('scan orders from Shopify'));
    flow('scan orders from Shopify').press();
    await quiet();
    vi.restoreAllMocks();
    expect(text('#shopify-status')).toBe(`${read}, but there was no scan: the late orders card says why.`);
    expect(text('#orders-status')).toMatch(/^This browser could not fingerprint the orders/);
  }, 20_000);

  it('the late orders card is busy for as long as the scan of orders from Shopify runs', async () => {
    const f = flow('scan orders from Shopify');
    const n = await ready(f);
    let during: boolean | null = null;
    host.after = (i) => void (i === n + 1 && (during = $<HTMLButtonElement>('#run-scan').disabled));
    f.press();
    await quiet();
    expect(during).toBe(true);
    expect($<HTMLButtonElement>('#run-scan').disabled).toBe(false);
  });

  it('a baseline: not saved; or saved, and the check against it not', async () => {
    expect((await cut('save the baseline', -1)).says).toBe(`Could not save the baseline: ${NOT_SENT}`);
    expect((await cut('save the baseline', 0)).says).toBe(`Saved pattern.pdf as the baseline. The check against it was not saved: ${NOT_SENT}`);
    expect(host.rows.shops.find((x) => x.user_id === ANN)?.baseline).toMatchObject({ fileName: 'pattern.pdf' });
  });

  it('the schedule, and a seed inbox check that went through before the session changed', async () => {
    expect((await cut('save the schedule', -1)).says).toBe(`The schedule was not saved. ${NOT_SENT}`);
    expect((await cut('seed check, password typed, to be kept', 0)).says).toMatch(/^No email from typed\.example .* The app password is kept, encrypted\.$/);
    expect(host.rows.seed_inboxes.find((r) => r.user_id === ANN)).toMatchObject({ address: 'typed@gmail.com', has_secret: true });
  });

  it('what is read again at the end of a press cannot be: each card says so, and keeps what it shows', async () => {
    const c = await cut('place a canary, its email arrives', 8);
    expect(c.sent[8]).toBe('PATCH canary_orders as Ann');
    expect(c.says).toMatch(/^The canary's email arrived after/);
    expect(text('#seed-status')).toBe(NOT_SENT);
    expect($<HTMLInputElement>('#seed-address').value).toBe('ann.canary@gmail.com');
    expect($('#seed-forget').hidden).toBe(false);
    expect(text('#canary-list')).toBe(`Could not load your Shopify connection: ${NOT_SENT}`);
    expect($('#shopify-connected-box').hidden).toBe(false);
    // What the seed card said of the press itself is not written over.
    expect((await cut('seed check, password kept', 0)).says).toMatch(/^No email from orders@ann/);
  });
});

describe('before her shop is loaded', () => {
  const baseline = { sha256: 'b'.repeat(64), fileName: 'old.pdf', size: 1, contentType: 'application/pdf', host: 'files.example', setAt: '2026-11-01T00:00:00Z' };
  /** Ann's page, with `act` done while the list of her shops is out. */
  async function early(act: () => void, none = false) {
    await openAs(ANN, none ? FLOWS.find((f) => f.name.startsWith('connect the shop, no'))!.without : [], undefined, () => {
      const shop = host.rows.shops.find((x) => x.user_id === ANN);
      if (shop) Object.assign(shop, { delivery_app: 'sky-pilot', baseline });
      host.after = async (i) => {
        if (i !== 0) return;
        act();
        await new Promise((r) => setTimeout(r, 30));
      };
    });
    await quiet();
    return host.rows.shops.filter((x) => x.user_id === ANN);
  }
  const pick = (v: string) => {
    $<HTMLSelectElement>('#shop-app').value = v;
    $('#shop-app').dispatchEvent(new Event('change'));
  };

  it('a name saved keeps the delivery app and the baseline she had', async () => {
    const shops = await early(() => {
      type('#shop-name', 'New name');
      $('#save-shop').click();
    });
    expect(shops).toEqual([expect.objectContaining({ id: shopId(ANN), name: 'New name', delivery_app: 'sky-pilot', baseline })]);
    expect($<HTMLSelectElement>('#shop-app').value).toBe('sky-pilot');
    expect(text('#shop-status')).toBe('Shop saved.');
  });

  it('a delivery app she chose is saved, also when it is the default, also for a first shop', async () => {
    const save = (v: string) => () => {
      type('#shop-name', 'New name');
      pick(v);
      $('#save-shop').click();
    };
    expect((await early(save('filemonk')))[0]).toMatchObject({ name: 'New name', delivery_app: 'filemonk', baseline });
    expect((await early(save('unknown')))[0]).toMatchObject({ name: 'New name', delivery_app: 'unknown' });
    expect(await early(save('filemonk'), true)).toEqual([expect.objectContaining({ name: 'New name', delivery_app: 'filemonk', baseline: null })]);
    // Loaded again, what the list shows is saved.
    await early(() => undefined);
    pick('filemonk');
    $('#save-shop').click();
    await quiet();
    expect(host.rows.shops.find((x) => x.user_id === ANN)).toMatchObject({ delivery_app: 'filemonk' });
  });

  it('a choice made before the shop came in is not one afterwards, nor for the next person', async () => {
    await early(() => pick('filemonk'));
    expect($<HTMLSelectElement>('#shop-app').value).toBe('sky-pilot');
    pick('filemonk');
    Object.assign(host.rows.shops.find((x) => x.user_id === BOB)!, { delivery_app: 'sky-pilot' });
    host.after = async (_i, request) => {
      if (request !== 'GET shops as Bob') return;
      type('#shop-name', 'Bob renamed');
      $('#save-shop').click();
      await new Promise((res) => setTimeout(res, 30));
    };
    await hears(BOB);
    await quiet();
    expect(host.rows.shops.find((x) => x.user_id === BOB)).toMatchObject({ name: 'Bob renamed', delivery_app: 'sky-pilot' });
  });

  it('once the shop is in, an app the page itself filled in from an email is saved as shown', async () => {
    await early(() => undefined);
    $<HTMLSelectElement>('#shop-app').value = 'filemonk';
    $('#save-shop').click();
    await quiet();
    expect(host.rows.shops.find((x) => x.user_id === ANN)).toMatchObject({ delivery_app: 'filemonk' });
  });

  it('a check is judged against her baseline', async () => {
    const shops = await early(() => {
      type('#eml-paste', RAW);
      flow('check a pasted email').press();
    });
    expect(shops).toHaveLength(1);
    expect(document.querySelector('[data-finding="baseline-differs"]')).not.toBeNull();
    expect(text('#set-baseline')).toBe('Save this file as the new baseline');
    const saved = host.rows.checks.filter((c) => c.user_id === ANN).at(-1);
    expect(JSON.stringify(saved?.report)).toContain('baseline-differs');
  });
});

describe('an ordinary failure, with Ann signed in', () => {
  /** Request number `k` of the press is refused by the server. */
  async function broken(name: string, k: number) {
    const f = flow(name);
    const n = await ready(f);
    host.breaks = n + k;
    f.press();
    await quiet();
    expect(text('main')).not.toContain(NOT_SENT);
    return { says: text(f.says), sent: host.sent.slice(n) };
  }

  it('is told in its own words, and the lists are read again', async () => {
    const del = await broken('delete a check', 0);
    expect(del.says).toBe('Could not delete: checks: broken');
    expect(del.sent).toEqual(['DELETE checks as Ann', 'GET checks as Ann']);
    expect((await broken('delete a scan', 0)).sent).toEqual(['DELETE order_scans as Ann', 'GET order_scans as Ann']);
    const scan = await broken('scan an orders file', 2);
    expect(scan.says).toBe('Scanned, but not saved: order_scans: broken');
    expect(scan.sent).toHaveLength(4);
    expect((await broken('scan orders from Shopify', 3)).says).toBe('Read 1 order from Shopify. The scan is in the late orders card, but it was not saved: the card says why.');
    const forget = await broken('forget the seed inbox', 0);
    expect(forget.says).toBe('Could not forget the seed inbox: seed_inboxes: broken');
    expect(forget.sent.length).toBeGreaterThan(5);
    const cut = await broken('disconnect the shop', 0);
    expect(cut.says).toBe('Could not disconnect: shop_connections: broken');
    expect(cut.sent).toHaveLength(4);
    const noShop = flow('connect the shop, no shop yet').without;
    for (const [name, k, words] of [
      ['scan an orders file', 1, 'Could not read your earlier scans: order_scans: broken'],
      ['scan an orders file', 3, 'Scanned, but not saved: order_scans: broken'],
      ['seed check, password kept', 0, 'broken'],
    ] as const) {
      const f = { ...flow(name), without: name.startsWith('scan') ? noShop : undefined };
      const n = await ready(f);
      host.breaks = n + k;
      f.press();
      await quiet();
      expect(text(f.says)).toBe(words);
    }
    expect((await broken('seed check, password typed, not kept, no shop yet', 0)).says).toBe('Could not check the seed inbox: shops: broken');
    expect((await broken('check a pasted email, no shop yet', 2)).says).toBe('Checked, but not saved: checks: broken');
    expect((await broken('connect the shop, no shop yet', 1)).says).toBe('broken');
    expect((await broken('save the schedule', 0)).says).toBe('broken');
    expect((await broken('place a canary, its email arrives', 0)).says).toBe('broken');
    const look = await broken("look for an earlier canary's email", 0);
    expect(look.says).toBe('Could not look in the seed inbox: broken');
    expect(look.sent.slice(0, 2)).toEqual(['POST /api/seed-check as Ann', 'PATCH canary_orders as Ann']);
    expect(look.sent.length).toBeGreaterThan(4);
    // An email found, or a wait that ended, whose result the database refuses: the cards are read again all the same.
    const found = await broken("look for an earlier canary's email, found", 4);
    expect(found.says).toBe('The email was found, but the canary could not be updated: canary_orders: broken');
    expect(found.sent.length).toBeGreaterThan(6);
    const end = await broken('place a canary, no email', 10);
    expect(end.sent[10]).toBe('PATCH canary_orders as Ann');
    expect(end.sent.length).toBeGreaterThan(12);
    // A failed look whose own error cannot be written down either.
    const n = await ready(flow("look for an earlier canary's email"));
    host.rows.shops = host.rows.shops.filter((x) => x.id !== shopId(ANN));
    host.breaks = n + 1;
    flow("look for an earlier canary's email").press();
    await quiet();
    expect(host.sent.length).toBeGreaterThan(n + 3);
    // The connection cannot be read again: the card shows none.
    await broken("look for an earlier canary's email", 3);
    expect($('#shopify-connected-box').hidden).toBe(true);
    expect(text('#canary-list')).toBe('Could not load your Shopify connection: shop_connections: broken');
  }, 40_000);

  it('a history that cannot be read on a visit says what went wrong', async () => {
    await openAs(ANN, [], undefined, () => (host.breaks = 1));
    expect(host.sent[1]).toBe('GET checks as Ann');
    expect(text('#check-status')).toBe('Could not load your history: checks: broken');
  });
});

describe('a refused press leaves the other cards as they were', () => {
  it.each([
    ['seed check, password kept', -1],
    ['forget the seed inbox', -1],
    ['disconnect the shop', -1],
    ['delete a scan', -1],
    ['scan an orders file', 1],
    ["look for an earlier canary's email", -1],
    ["look for an earlier canary's email, found", 2],
    ['place a canary, its email arrives', 3],
    ['place a canary, no email', 9],
  ])('%s, cut after request %i', async (name, k) => {
    await cut(name, k);
    expect(text('#canary-list')).toContain('Ann1');
    expect(text('#scan-list')).toContain('Ann orders.csv');
    expect($<HTMLInputElement>('#seed-address').value).toBe('ann.canary@gmail.com');
    expect($('#seed-forget').hidden).toBe(false);
    expect(text('#sched-status')).toBe('');
    if (!name.includes('seed')) expect(text('#seed-status')).toBe('');
    expect($('#shopify-connected-box').hidden).toBe(false);
    for (const b of ['#run-check', '#run-scan', '#seed-check', '#canary-place', '#sched-save', '#shopify-connect']) expect($<HTMLButtonElement>(b).disabled, b).toBe(false);
  });
});

describe('a check whose link test was refused', () => {
  it('is not saved even if Ann is back a moment later', async () => {
    const f = flow('check a pasted email');
    const n = await ready(f);
    signIn(sessionOf(BOB));
    f.press();
    for (let i = 0; i < 500 && !text('#result').includes('could not be confirmed'); i += 1) await new Promise((r) => setTimeout(r, 1));
    signIn(sessionOf(ANN));
    await quiet();
    expect(host.sent.slice(n)).toEqual([]);
  });

  it('an earlier check opened while the link is tested stays on the page', async () => {
    const f = flow('check a pasted email');
    const n = await ready(f);
    host.after = async (i) => {
      if (i !== n) return;
      $('[data-view]').click();
      await new Promise((r) => setTimeout(r, 30));
    };
    f.press();
    await quiet();
    expect(text('#result')).toContain('Ann check');
    expect(host.sent.slice(n)).toEqual(['POST /api/link-check as Ann', 'GET checks as Ann']);
  });
});

describe('a visitor', () => {
  it("is sent out as nobody: no token of someone who signed in elsewhere goes with the link of a visitor's check", async () => {
    await openAs(ANN, [], null);
    expect(text('#save-note')).toMatch(/^Sign in to keep/);
    const n = host.sent.length;
    signIn(sessionOf(BOB));
    type('#eml-paste', RAW);
    flow('check a pasted email').press();
    await quiet();
    expect(host.sent.slice(n)).toEqual([]);
    expect(text('#result')).toContain('Sign in to test real download links');
    expect(text('#check-status')).toBe('Checked. Sign in to keep this check.');
  });
});
