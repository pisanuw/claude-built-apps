/**
 * The page: the delivery-email check, the seed inbox, canary orders from
 * Shopify, the late-order scan, the shop, and the shop's history.
 * Everything the page needs from outside comes through AppDeps, so the
 * tests run it under jsdom with memory stores and fake link tests.
 */
import { analyseEmail, EmailError } from '../core/email';
import { baselineFrom, evaluate, toReport, verdictOf } from '../core/findings';
import { APP_NAMES, downloadCandidates } from '../core/links';
import { sampleEmail, sampleFileUrl } from '../core/sample';
import type { SeedOrigin } from '../core/seedwhere';
import type { DeliveryAppId, EmailAnalysis, FoundLink, LinkResult, Placement } from '../core/types';
import { isMoved, SESSION_MOVED, SessionMoved, shopMade } from '../lib/person-client';
import { newId } from '../lib/repository';
import { byNewest, HISTORY_LIMIT, type CheckRow, type ShopRow, type Stores } from '../store/stores';
import { clear, h, when } from './dom';
import { LinkTestSkipped } from './linkclient';
import { mountOrders } from './orders';
import { PLACEMENT_TEXT, renderReport, VERDICT_TEXT } from './report';
import { mountSchedule } from './schedule';
import { mountSeed } from './seed';
import type { SeedRequest, SeedResponse } from './seedclient';
import type { ShopClient } from './shopclient';
import { mountShopify } from './shopify';

export interface AppDeps {
  /** Stores for the current sign-in state. */
  stores: Stores;
  /** Tests a link; `token` is the session token of the person the check is for, or null signed out. */
  checkLink: (url: string, token: () => Promise<string | null>) => Promise<LinkResult>;
  /** Hashes an orders export (tests pass a fake; the page uses Web Crypto). */
  digest?: (data: ArrayBuffer) => Promise<ArrayBuffer>;
  /** Offers a file to the visitor (tests capture it). */
  download?: (name: string, text: string) => void;
  /** Mounts the sign-in panel and calls back with the stores to use whenever the user changes; absent without Supabase. */
  mountAuth?: (el: HTMLElement, onStores: (stores: Stores) => void) => void;
  origin: string;
  basePath: string;
  now?: () => Date;
  /** The seed inbox check (absent in previews: the card then offers the sample only). */
  seed?: {
    /** The token when the stores bring none of their own (tests). */
    token?: () => Promise<string | null>;
    check: (req: SeedRequest, token: string) => Promise<SeedResponse>;
    keepAvailable: () => Promise<boolean>;
  };
  /** The Shopify routes (absent in previews: the card then offers the sample only). */
  shopify?: ShopClient;
  /** Waits (tests pass a fake clock's). */
  sleep?: (ms: number) => Promise<void>;
  /** Minutes west of UTC for the schedule card (tests pass a fixed one). */
  offsetMin?: () => number;
}

const PLACEMENTS: Placement[] = ['inbox', 'promotions', 'spam', 'other', 'unknown'];
const APP_IDS = Object.keys(APP_NAMES) as DeliveryAppId[];

interface Current {
  analysis: EmailAnalysis;
  placement: Placement;
  link: LinkResult | null;
  linkSkipped: string;
  linkUrl: string;
  savedId: string | null;
  seed: SeedOrigin | null;
}

export function mountApp(root: HTMLElement, deps: AppDeps): { refresh: () => Promise<void> } {
  const now = deps.now ?? (() => new Date());
  let stores = deps.stores;
  let shop: ShopRow | null = null;
  let current: Current | null = null;
  let busy = false;
  /** The shop's own loading: a new shop is made only once it is known that there is none. */
  let shopLoaded: Promise<void> = Promise.resolve();
  /** The person has chosen in the delivery app list since the shop was last shown there. */
  let appPicked = false;
  /** The token of the person `at` is for. */
  const tokenOf = async (at: Stores): Promise<string | null> => (at.token ?? deps.seed?.token)?.() ?? null;

  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite', id: 'check-status' });
  const say = (text: string) => {
    status.textContent = text;
  };
  // The shop card's own status line, so its messages show next to its button on a phone.
  const shopStatus = h('p', { class: 'status', role: 'status', 'aria-live': 'polite', id: 'shop-status' });
  const sayShop = (text: string) => {
    shopStatus.textContent = text;
  };

  // Shop settings.
  const shopName = h('input', { id: 'shop-name', type: 'text', maxlength: '120', autocomplete: 'organization', placeholder: 'My pattern shop' });
  const appSelect = h('select', { id: 'shop-app' }, ...APP_IDS.map((id) => h('option', { value: id }, id === 'unknown' ? 'Not sure / other' : APP_NAMES[id])));
  const baselineLine = h('p', { class: 'baseline', id: 'baseline-line' });
  const saveShop = h('button', { type: 'button', id: 'save-shop' }, 'Save shop');
  const saveNote = h('p', { class: 'hint', id: 'save-note' });

  // The check form.
  const fileInput = h('input', { id: 'eml-file', type: 'file', accept: '.eml,message/rfc822,.txt' });
  const paste = h('textarea', { id: 'eml-paste', rows: '6', spellcheck: 'false', placeholder: 'Or paste the email source here (Gmail: More, then "Show original", then "Copy to clipboard")' });
  const placementBox = h(
    'fieldset',
    { class: 'placement' },
    h('legend', {}, 'Where did it land?'),
    ...PLACEMENTS.map((p) =>
      h('label', {}, h('input', { type: 'radio', name: 'placement', value: p, checked: p === 'unknown' }), ` ${p === 'unknown' ? 'Not sure' : PLACEMENT_TEXT[p]}`),
    ),
  );
  const checkBtn = h('button', { type: 'submit', id: 'run-check', class: 'primary' }, 'Check this email');
  const sampleBtn = h('button', { type: 'button', id: 'run-sample' }, 'Try the sample email');
  const form = h(
    'form',
    { id: 'check-form', novalidate: true },
    h('label', { for: 'eml-file', class: 'block' }, 'The delivery email (.eml file)'),
    fileInput,
    h('label', { for: 'eml-paste', class: 'visually-hidden' }, 'Email source'),
    paste,
    placementBox,
    h('div', { class: 'actions' }, checkBtn, sampleBtn),
  );

  const result = h('div', { id: 'result', tabindex: '-1' });
  const history = h('div', { id: 'history' });
  const authEl = h('section', { id: 'signin', 'aria-label': 'Sign in' });
  const seedCard = mountSeed({
    stores: () => stores,
    shop: () => shop,
    ensureShop,
    token: tokenOf,
    check: deps.seed?.check ?? (async () => ({ found: false, kept: false, saved: false })),
    keepAvailable: deps.seed?.keepAvailable ?? (async () => false),
    runEmail: runWhenFree,
    runSample: () => runSampleEmail({ placement: 'promotions', seed: { where: 'promotions', receivedAt: '' } }),
    suggestSender: () => current?.analysis.from.address ?? '',
    onChange: async () => {
      const at = stores;
      await shopifyCard.refresh();
      if (stores === at) await scheduleCard.refresh();
    },
  });
  const orders = mountOrders({ stores: () => stores, ensureShop, shop: () => shop, now, digest: deps.digest, download: deps.download });
  const shopifyCard = mountShopify({
    stores: () => stores,
    shop: () => shop,
    ensureShop,
    token: tokenOf,
    client: deps.shopify ?? null,
    seedCheck: deps.seed?.check ?? (async () => ({ found: false, kept: false, saved: false })),
    runEmail: runWhenFree,
    runSample: async (at) => {
      while (busy && stores === at) await new Promise((r) => setTimeout(r, 50));
      return stores === at ? runSampleEmail({ placement: 'promotions', seed: { where: 'promotions', receivedAt: '' } }) : null;
    },
    scanOrders: (imp, label, at) => orders.runImport(imp, label, at),
    seedChanged: () => seedCard.refresh(),
    chosenChanged: () => scheduleCard.refresh(),
    now,
    sleep: deps.sleep,
  });
  const scheduleCard = mountSchedule({
    stores: () => stores,
    shop: () => shop,
    token: tokenOf,
    client: deps.shopify ?? null,
    chosen: () => shopifyCard.chosen(),
    now,
    offsetMin: deps.offsetMin,
  });

  root.replaceChildren(
    h(
      'header',
      { class: 'top' },
      // The light and dark mode switch, then sign-in, at the right of the top row, as on UpvoteMe (src/lib/auth.ts mountSignIn).
      h('div', { class: 'top-bar' }, h('h1', {}, 'Delivery Canary'), h('hw-theme-toggle'), authEl),
      h('p', { class: 'tagline' }, 'Does your download email reach the inbox, and does its link still open the right file? Check one in a minute.'),
    ),
    h(
      'main',
      {},
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'check-h' },
        h('h2', { id: 'check-h' }, 'Check a delivery email'),
        h(
          'details',
          { class: 'howto' },
          h('summary', {}, 'How to get the email from Gmail'),
          h(
            'ol',
            {},
            h('li', {}, 'Place a test order in your shop (a 100% off code works) using a Gmail address you keep for testing.'),
            h('li', {}, 'Open the download email in that Gmail account and note where it landed: Inbox, Promotions or Spam.'),
            h('li', {}, 'Choose More (the three dots next to Reply), then "Download message". Drop the .eml file here.'),
          ),
          h('p', {}, 'The email is read in your browser and never uploaded. Only the download link is tested, and only its host and the result are saved.'),
        ),
        form,
        status,
        result,
      ),
      seedCard.el,
      shopifyCard.el,
      scheduleCard.el,
      orders.el,
      h(
        'section',
        { class: 'card', 'aria-labelledby': 'shop-h' },
        h('h2', { id: 'shop-h' }, 'Your shop'),
        h('div', { class: 'grid2' }, h('div', {}, h('label', { for: 'shop-name', class: 'block' }, 'Shop name'), shopName), h('div', {}, h('label', { for: 'shop-app', class: 'block' }, 'Delivery app'), appSelect)),
        baselineLine,
        h('div', { class: 'actions' }, saveShop),
        shopStatus,
        saveNote,
      ),
      h('section', { class: 'card', 'aria-labelledby': 'history-h' }, h('h2', { id: 'history-h' }, 'History'), history),
    ),
  );

  function placementChosen(): Placement {
    const el = placementBox.querySelector<HTMLInputElement>('input[name="placement"]:checked');
    return (el?.value as Placement | undefined) ?? 'unknown';
  }

  function setPlacement(p: Placement): void {
    const el = placementBox.querySelector<HTMLInputElement>(`input[value="${p}"]`);
    if (el) el.checked = true;
  }

  function renderShop(): void {
    shopName.value = shop?.name ?? '';
    appPicked = false;
    appSelect.value = shop?.delivery_app && APP_IDS.includes(shop.delivery_app as DeliveryAppId) ? shop.delivery_app : 'unknown';
    const b = shop?.baseline;
    baselineLine.textContent = b
      ? `Baseline file: ${b.fileName || 'unnamed file'} from ${b.host}, saved ${when(b.setAt)}. Later checks compare the delivered file with it.`
      : 'No baseline file yet. After a check whose link gives the right file, save it as the baseline.';
    saveNote.textContent = stores.saved ? 'Saved to your account.' : 'Sign in to keep your shop and its history. Signed out, nothing leaves this page.';
  }

  /**
   * The shop of the person `at` is for, made now when there is none (`onMade` then gets it). Refused once the page
   * shows someone else: `shop` is then theirs.
   */
  async function ensureShop(at: Stores, onMade?: (s: ShopRow) => void): Promise<ShopRow> {
    if (stores === at && shop) return shop;
    const typed = { name: shopName.value.trim() || 'My shop', delivery_app: appSelect.value };
    if (stores === at) await shopLoaded;
    if (stores !== at) throw new SessionMoved();
    if (shop) return shop;
    const made = await at.shops.put({ id: newId(), ...typed, baseline: null, created_at: now().toISOString() });
    if (stores !== at) throw new SessionMoved();
    shop = made;
    renderShop();
    onMade?.(made);
    return made;
  }

  async function renderHistory(at: Stores): Promise<void> {
    clear(history);
    let rows: Awaited<ReturnType<Stores['checks']['summaries']>>;
    try {
      rows = shop ? await at.checks.summaries(shop.id) : [];
    } catch (e) {
      if (stores !== at) return;
      if (!isMoved(e)) throw e;
      history.append(h('p', { class: 'empty' }, `Could not load your history. ${SESSION_MOVED}`));
      return;
    }
    if (stores !== at) return;
    if (!rows.length) {
      history.append(h('p', { class: 'empty' }, at.saved ? 'No checks yet. Your checks will be listed here.' : 'Checks made while signed out are listed here until you leave the page.'));
      return;
    }
    const list = h('ul', { class: 'history-list' });
    for (const c of rows) {
      const view = h('button', { type: 'button', class: 'link', 'data-view': c.id }, 'View');
      const del = h('button', { type: 'button', class: 'link danger', 'data-delete': c.id, 'aria-label': `Delete the check of ${when(c.created_at)}` }, 'Delete');
      view.addEventListener('click', () => {
        void (async () => {
          let full: CheckRow | undefined;
          try {
            full = await at.checks.get(c.id);
          } catch (e) {
            if (stores === at) say(`Could not open the check: ${(e as Error).message}`);
            return;
          }
          if (stores !== at) return;
          if (!full) {
            say('That check is no longer saved.');
            return;
          }
          current = null;
          clear(result);
          result.append(renderReport(full.report, { verdict: full.verdict, checkedAt: full.created_at }));
          result.focus();
        })();
      });
      del.addEventListener('click', () => {
        void (async () => {
          try {
            await at.checks.remove(c.id);
            if (stores !== at) return;
            if (current?.savedId === c.id) current.savedId = null;
            say('Check deleted.');
          } catch (e) {
            if (stores !== at) return;
            say(`Could not delete: ${(e as Error).message}`);
            if (isMoved(e)) return;
          }
          await renderHistory(at);
        })();
      });
      list.append(
        h(
          'li',
          { class: `verdict-${c.verdict}` },
          h('span', { class: 'when' }, when(c.created_at)),
          h('span', { class: 'v' }, VERDICT_TEXT[c.verdict]),
          h('span', { class: 'p' }, PLACEMENT_TEXT[c.placement]),
          h('span', { class: 's' }, c.subject),
          h('span', { class: 'row-actions' }, view, del),
        ),
      );
    }
    history.append(list);
    if (rows.length >= HISTORY_LIMIT) history.append(h('p', { class: 'hint' }, `Showing the latest ${HISTORY_LIMIT} checks.`));
  }

  async function loadShop(at: Stores): Promise<void> {
    try {
      const shops = byNewest(await at.shops.list());
      if (stores !== at) return;
      shop = shops[shops.length - 1] ?? null; // the oldest: the first shop made
    } catch (e) {
      if (stores !== at) return;
      shop = null;
      sayShop(`Could not load your shop: ${(e as Error).message}`);
    }
    renderShop();
  }

  async function load(): Promise<void> {
    const at = stores;
    sayShop('');
    shopLoaded = loadShop(at);
    await shopLoaded;
    if (stores !== at) return;
    try {
      await renderHistory(at);
    } catch (e) {
      if (stores === at) say(`Could not load your history: ${(e as Error).message}`);
    }
    for (const card of [seedCard, shopifyCard, scheduleCard, orders]) {
      if (stores !== at) return;
      await card.refresh();
    }
  }

  /**
   * Re-evaluates the check `mine` (after a new link test or a new baseline), shows it, and saves it when `save`.
   * `unsaved` opens the sentence that tells why it was not saved.
   */
  async function show(at: Stores, mine: Current, save: boolean, unsaved = 'Checked, but not saved'): Promise<void> {
    // The shop's baseline is part of the answer.
    await shopLoaded;
    if (stores !== at || current !== mine) return;
    const input = { analysis: mine.analysis, placement: mine.placement, link: mine.link, linkSkipped: mine.linkSkipped, baseline: shop?.baseline ?? null, seed: mine.seed };
    const findings = evaluate(input);
    const verdict = verdictOf(findings);
    const report = toReport(input, findings);
    clear(result);
    result.append(renderReport(report, { verdict }));
    const extra = h('div', { class: 'after' });
    const good = mine.link ? baselineFrom(mine.link, now()) : null;
    if (good && (!shop?.baseline || shop.baseline.sha256 !== good.sha256)) {
      const b = h('button', { type: 'button', id: 'set-baseline' }, shop?.baseline ? 'Save this file as the new baseline' : 'Save this file as the baseline');
      b.addEventListener('click', () => void setBaseline(at, mine));
      extra.append(b);
    }
    const others = downloadCandidates(mine.analysis.links).filter((l) => l.url !== mine.linkUrl);
    if (others.length) {
      extra.append(h('p', {}, 'Other links that may be the download:'));
      const ul = h('ul', { class: 'others' });
      for (const l of others.slice(0, 5)) ul.append(h('li', {}, otherLinkButton(l, at, mine)));
      extra.append(ul);
    }
    if (extra.childNodes.length) result.append(extra);
    if (!save) {
      result.focus();
      return;
    }
    let made = '';
    try {
      const s = await ensureShop(at, (row) => (made = shopMade(row)));
      const row: CheckRow = { id: mine.savedId ?? newId(), shop_id: s.id, created_at: now().toISOString(), verdict, placement: mine.placement, subject: mine.analysis.subject, report };
      await at.checks.put(row);
      mine.savedId = row.id;
      if (stores !== at) return;
      say(at.saved ? 'Checked and saved to your history.' : 'Checked. Sign in to keep this check.');
    } catch (e) {
      if (stores !== at) return;
      say(`${unsaved}: ${(e as Error).message}${isMoved(e) ? made : ''}`);
    }
    await renderHistory(at);
    if (stores === at) result.focus();
  }

  function otherLinkButton(l: FoundLink, at: Stores, mine: Current): HTMLButtonElement {
    let host = '';
    try {
      host = new URL(l.url).hostname;
    } catch {
      /* found links are valid URLs */
    }
    const b = h('button', { type: 'button', class: 'link' }, `Test the link "${l.text || host}" (${host})`);
    b.addEventListener('click', () => void retest(l.url, at, mine));
    return b;
  }

  /** Tests the link and shows the check. When the test was refused for the person, nothing more is sent: the check is shown, not saved. */
  async function testAndShow(url: string, at: Stores, mine: Current): Promise<void> {
    mine.linkUrl = url;
    mine.link = null;
    mine.linkSkipped = '';
    let refused = false;
    try {
      say('Testing the download link…');
      mine.link = await deps.checkLink(url, () => tokenOf(at));
    } catch (e) {
      refused = isMoved(e);
      mine.linkSkipped = refused ? 'The sign-in for this account could not be confirmed.' : e instanceof LinkTestSkipped ? e.message : 'The link test could not run.';
    }
    await show(at, mine, !refused);
    if (refused && stores === at) say(`The email was read, but its download link was not tested and the check was not saved. ${SESSION_MOVED}`);
  }

  async function retest(url: string, at: Stores, mine: Current): Promise<void> {
    if (busy || stores !== at || current !== mine) return;
    busy = true;
    try {
      await testAndShow(url, at, mine);
    } finally {
      if (stores === at) busy = false;
    }
  }

  async function setBaseline(at: Stores, mine: Current): Promise<void> {
    const b = mine.link && baselineFrom(mine.link, now());
    if (!b || stores !== at || current !== mine) return;
    const saved = `Saved ${b.fileName || 'this file'} as the baseline.`;
    try {
      const s = await ensureShop(at);
      const kept = await at.shops.put({ ...s, baseline: b, updated_at: now().toISOString() });
      if (stores !== at) return;
      shop = kept;
      renderShop();
      say(saved);
    } catch (e) {
      if (stores === at) say(`Could not save the baseline: ${(e as Error).message}`);
      return;
    }
    await show(at, mine, true, `${saved} The check against it was not saved`);
  }

  /** Checks one email; `from` gives Gmail's placement when the seed inbox found it. The saved check's id, or null. */
  async function run(raw: string | ArrayBuffer, at: Stores, from?: { placement: Placement; seed: SeedOrigin }): Promise<string | null> {
    if (busy || stores !== at) return null;
    busy = true;
    checkBtn.disabled = true;
    sampleBtn.disabled = true;
    try {
      say('Reading the email…');
      let analysis: EmailAnalysis;
      try {
        analysis = await analyseEmail(raw);
      } catch (e) {
        if (stores !== at) return null;
        clear(result);
        say(e instanceof EmailError ? e.message : 'This file could not be read as an email.');
        return null;
      }
      if (stores !== at) return null;
      let placement = from?.placement ?? placementChosen();
      if (placement === 'unknown' && analysis.labelPlacement) placement = analysis.labelPlacement;
      if (!from) setPlacement(placement); // the seed inbox's placement is not a choice in this form
      if (shop?.delivery_app === 'unknown' || !shop) {
        if (analysis.app.id !== 'unknown') appSelect.value = analysis.app.id;
      }
      const mine: Current = { analysis, placement, link: null, linkSkipped: '', linkUrl: '', savedId: null, seed: from?.seed ?? null };
      current = mine;
      const best = downloadCandidates(analysis.links)[0];
      if (best) await testAndShow(best.url, at, mine);
      else await show(at, mine, true);
      // Signing out meanwhile clears `current`; this check's own record still says what was saved (code review).
      return mine.savedId;
    } finally {
      if (stores === at) free();
    }
  }

  function free(): void {
    busy = false;
    checkBtn.disabled = false;
    sampleBtn.disabled = false;
  }

  /** Checks an email found in the seed inbox of the person `at` is for; nothing once the page shows someone else. */
  async function runWhenFree(raw: string | ArrayBuffer, placement: Placement, seed: SeedOrigin, at: Stores): Promise<string | null> {
    // A check already running (its link test) would make run() drop this one: wait for it (code review).
    while (busy && stores === at) await new Promise((r) => setTimeout(r, 50));
    return run(raw, at, { placement, seed });
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const at = stores;
    const file = fileInput.files?.[0];
    if (file) {
      void file.arrayBuffer().then(
        (raw) => run(raw, at),
        () => stores === at && say('The file could not be opened.'),
      );
      return;
    }
    if (paste.value.trim()) {
      void run(paste.value, at);
      return;
    }
    say('Choose the .eml file of a delivery email, or paste its source, or try the sample.');
  });

  function runSampleEmail(from?: { placement: Placement; seed: SeedOrigin }): Promise<string | null> {
    const raw = sampleEmail(sampleFileUrl(deps.origin, deps.basePath));
    fileInput.value = '';
    paste.value = raw;
    setPlacement('unknown');
    return run(raw, stores, from);
  }

  sampleBtn.addEventListener('click', () => {
    void runSampleEmail();
  });

  appSelect.addEventListener('change', () => (appPicked = true));
  saveShop.addEventListener('click', () => {
    void (async () => {
      const at = stores;
      const app = appSelect.value;
      // Before the shop is loaded the list shows its default, which is the person's choice only if they made one.
      const chosen = appPicked || shop !== null;
      const name = shopName.value.trim();
      if (!name) {
        sayShop('Give the shop a name first.');
        shopName.focus();
        return;
      }
      try {
        await shopLoaded;
        if (stores !== at) return;
        const base: ShopRow = shop ?? { id: newId(), name, delivery_app: app, baseline: null, created_at: now().toISOString() };
        const kept = await at.shops.put({ ...base, name, delivery_app: chosen ? app : base.delivery_app, updated_at: now().toISOString() });
        if (stores !== at) return;
        shop = kept;
        renderShop();
        sayShop(at.saved ? 'Shop saved.' : 'Shop saved on this page. Sign in to keep it.');
      } catch (e) {
        if (stores === at) sayShop(`Could not save the shop: ${(e as Error).message}`);
      }
    })();
  });

  if (deps.mountAuth) {
    deps.mountAuth(authEl, (next) => {
      const was = stores;
      stores = next;
      // Nothing of the earlier person stays on the page or is used for the next one; a check still running stops by itself.
      shop = null;
      current = null;
      free();
      say('');
      clear(result);
      clear(history);
      if (was.saved) {
        // A visitor who signs in keeps the email they pasted; the next person does not get the last one's.
        paste.value = '';
        fileInput.value = '';
        setPlacement('unknown');
      }
      renderShop();
      seedCard.reset();
      shopifyCard.reset();
      scheduleCard.reset();
      orders.reset();
      void load();
    });
  } else {
    authEl.append(h('p', { class: 'hint' }, 'Preview: checks stay on this page.'));
  }
  void load();
  return { refresh: load };
}
