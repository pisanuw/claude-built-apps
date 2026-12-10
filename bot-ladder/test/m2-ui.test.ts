// @vitest-environment jsdom
/**
 * Milestone 2's page under jsdom: the bot console for the tick shown (AC-14), the kept draft and "Reset to starter"
 * (AC-15), the vision overlay (AC-18), and the signed-in screens (AC-30 to AC-38) with the real store
 * (src/lib/store.ts) through supabase-js against migration 0001 on PGlite (test/pglite-rest.ts). Includes the
 * change of person: A signs out, B signs in, and nothing of A's reaches B's view or B's next save.
 */
import { createClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { newGame, visibleCells, type Replay } from '../src/core/index.ts';
import { resimulate } from '../src/core/replay.ts';
import { NO_CHANGES, REPLAY_TOO_LARGE, SOURCE_TOO_LONG, supabaseStore, type BotStore, type StoreClient } from '../src/lib/store.ts';
import { BOT_GONE, NAME_FIRST, NAME_LATER, NO_BOTS, NO_REPLAYS, openEmailPanel, SIGN_IN_TO_SAVE, type Person } from '../src/ui/account.ts';
import { ASIDE_CONFIRM, DELETE_KEPT_CONFIRM, KEPT_NOTE, mountApp, OPEN_CONFIRM, PUT_BACK_CONFIRM, RESET_CONFIRM, SAVED_ASIDE_CONFIRM, type AccountDeps, type App } from '../src/ui/app.ts';
import { sha256 } from '../src/core/sha256.ts';
import { LOG_CUT, NOTHING_THIS_TICK } from '../src/ui/console.ts';
import { ASIDE_KEY, DRAFT_KEY, PENDING_SAVE_KEY, PENDING_SAVE_MS, SAVE_PRESS_KEY, markPendingSave, pendingSave, type KeyStore } from '../src/ui/draft.ts';
import { drawList, type DrawItem } from '../src/ui/draw.ts';
import type { RunMatch } from '../src/ui/runner.ts';
import { PAST_STARTER_SHAS, STARTER_BOT } from '../src/ui/starter.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { bot, factory, house, replayOf, STARTER_1708872 } from './helpers.ts';
import { PgRest, SCHEMA, tokenFor } from './pglite-rest.ts';

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy({}, { get: (_t, k) => (k === 'canvas' ? this : () => {}), set: () => true });
  } as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => document.body.replaceChildren());

const nodeRunner: RunMatch = (req) => ({ done: runRequest(factory, { type: 'run', ...req }), cancel: () => {} });

function memStore(): KeyStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

interface PageOpts {
  storage?: KeyStore | null;
  account?: AccountDeps;
  confirm?: (t: string) => boolean;
  download?: (name: string, text: string) => void;
  runMatch?: RunMatch;
  /** Whether the tab is in front (R2.F1-1); default true. */
  visible?: () => boolean;
  /** This tab's own storage (sessionStorage in the page, R6b.2-1); default: the page's in-memory one. */
  tabStorage?: KeyStore | null;
}
function page(o: PageOpts = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  const location = { hash: '' };
  const app: App = mountApp(root, { runMatch: o.runMatch ?? nodeRunner, readToken: () => '#888888', raf: () => 0, cancelRaf: () => {}, storage: o.storage ?? memStore(), account: o.account, confirm: o.confirm ?? (() => true), download: o.download, location, visible: o.visible ?? (() => true), ...(o.tabStorage !== undefined ? { tabStorage: o.tabStorage } : {}) });
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const go = (hash: string) => {
    location.hash = hash;
    app.route();
  };
  return { root, app, $, go, location };
}
const click = (e: HTMLElement | null) => {
  if (!e) throw new Error('no element');
  e.click();
};
const type = (e: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  e.value = v;
  e.dispatchEvent(new Event('input'));
};

let logReplay: Replay;
beforeAll(async () => {
  logReplay = await replayOf(bot('function onTick(view, api) { if (view.tick < 3) api.log("seen", view.tick); if (view.tick === 1) api.log("second"); }'), house('rusher'), 'open-field', 1);
});

/**
 * A count read once it has stopped changing: the same on four reads in a row, a database round trip apart (R2.F3-2
 * (1)). Another tab's save in flight lands first; this waits on the answers, and fails only after two seconds.
 */
async function settledCount(read: () => Promise<number>): Promise<number> {
  let last = await read();
  let same = 0;
  for (let i = 0; i < 200 && same < 3; i++) {
    await new Promise((r) => setTimeout(r, 10));
    const now = await read();
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return last;
}

describe('R2.1-8 (8): each button in My bots is named for its bot or replay', () => {
  it('Open in editor, Rename and Delete name the bot; a replay\'s Open and Delete name its label', async () => {
    const { ann } = await annWithBotFor('Alpha');
    const two = await ann.saveNewBot('Beta', 'function onTick() { /* 2 */ }');
    if (!two.ok) throw new Error(two.message);
    const kept = await ann.saveReplay('A good one', logReplay);
    if (!kept.ok) throw new Error(kept.message);
    const { $, go, root } = page({ account: account(A).deps });
    go('#/my-bots');
    await vi.waitFor(() => expect(root.querySelectorAll('.open-version')).toHaveLength(2));
    await vi.waitFor(() => expect($('.open-replay')).not.toBeNull());
    const names = (sel: string) => [...root.querySelectorAll(sel)].map((b) => b.getAttribute('aria-label')).sort();
    expect(names('.open-version')).toEqual(['Open in editor: Alpha', 'Open in editor: Beta']);
    expect(names('.rename')).toEqual(['Rename: Alpha', 'Rename: Beta']);
    expect(names('.delete-bot')).toEqual(['Delete: Alpha', 'Delete: Beta']);
    expect(names('.open-replay')).toEqual(['Open: A good one']);
    expect(names('.delete-replay')).toEqual(['Delete: A good one']);
  });
});

describe('AC-14: the bot console follows the tick being shown', () => {
  it('marks the lines of the tick shown as the viewer moves, and lists only them with "Only the tick shown"', () => {
    const { app, $ } = page();
    app.showReplay(logReplay);
    const rows = () => [...$('#bot-console').children].map((li) => [li.textContent, li.classList.contains('console-now')]);
    expect(rows()).toEqual([
      ['Tick 0: seen 0', true],
      ['Tick 1: seen 1', false],
      ['Tick 1: second', false],
      ['Tick 2: seen 2', false],
    ]);
    app.viewer.seek(1);
    expect(rows().filter(([, now]) => now).map(([t]) => t)).toEqual(['Tick 1: seen 1', 'Tick 1: second']);
    expect($('#bot-console [aria-current="true"]').textContent).toBe('Tick 1: seen 1');
    click($('#console-only-tick'));
    expect(rows()).toEqual([
      ['Tick 1: seen 1', true],
      ['Tick 1: second', true],
    ]);
    app.viewer.stepBy(1);
    expect(rows()).toEqual([['Tick 2: seen 2', true]]);
    app.viewer.seek(40);
    expect(rows()).toEqual([]);
    expect($('.console-quiet').hidden).toBe(false);
    expect($('.console-quiet').textContent).toBe(NOTHING_THIS_TICK);
  });

  it('caps the match at 200 lines of 200 characters and says "Log cut off"; the note is not a tick\'s line', async () => {
    const r = await replayOf(bot('function onTick(view, api) { api.log("x".repeat(500)); }'), house('idle'), 'open-field', 1);
    const { app, $ } = page();
    app.showReplay(r);
    const items = [...$('#bot-console').children];
    expect(items).toHaveLength(201);
    expect(items[0].textContent).toBe(`Tick 0: ${'x'.repeat(200)}`);
    expect(items.at(-1)?.textContent).toBe(LOG_CUT);
    click($('#console-only-tick'));
    expect([...$('#bot-console').children].map((li) => li.textContent)).toEqual([`Tick 0: ${'x'.repeat(200)}`]);
  });
});

describe('AC-15: the kept draft', () => {
  it('keeps the edited text across a reload, and "Reset to starter" puts the starter back after a confirmation', () => {
    const storage = memStore();
    const one = page({ storage });
    type(one.app.editor, 'function onTick() { /* mine */ }');
    expect(JSON.parse(storage.map.get(DRAFT_KEY)!).source).toBe('function onTick() { /* mine */ }');
    document.body.replaceChildren();
    const confirm = vi.fn(() => false);
    const two = page({ storage, confirm });
    expect(two.app.editor.value).toBe('function onTick() { /* mine */ }');
    click(two.$('#reset-starter'));
    expect(confirm).toHaveBeenCalledWith(RESET_CONFIRM);
    expect(two.app.editor.value).toBe('function onTick() { /* mine */ }');
    confirm.mockReturnValue(true);
    click(two.$('#reset-starter'));
    expect(two.app.editor.value).toBe(STARTER_BOT);
    expect(storage.map.has(DRAFT_KEY)).toBe(false);
    document.body.replaceChildren();
    expect(page({ storage }).app.editor.value).toBe(STARTER_BOT);
  });

  it('a blocked or broken store leaves a working page with the starter bot', async () => {
    const blocked: KeyStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    for (const storage of [blocked, null, (() => { const m = memStore(); m.setItem(DRAFT_KEY, '{not json'); return m; })()]) {
      const { app, $ } = page({ storage });
      expect(app.editor.value).toBe(STARTER_BOT);
      type(app.editor, 'function onTick() {}');
      click($('#reset-starter'));
      expect(app.editor.value).toBe(STARTER_BOT);
      document.body.replaceChildren();
    }
    const { app } = page({ storage: blocked });
    await app.run();
    expect(app.viewer.mode).toBe('replay');
  });
});

describe('AC-18: the vision overlay', () => {
  it('shades the cells the player does not see and hides the enemies outside its vision; none shows everything', () => {
    const s = newGame('open-field', 1);
    const all = drawList(s);
    expect(all.some((i) => i.kind === 'fog')).toBe(false);
    for (const side of [0, 1] as const) {
      const seen = visibleCells(s, side);
      const items = drawList(s, side);
      const fog = items.filter((i) => i.kind === 'fog');
      expect(fog.length).toBe(seen.length - seen.reduce((a, b) => a + b, 0));
      const other = side === 0 ? 'b' : 'a';
      const placed = (i: DrawItem): i is Extract<DrawItem, { kind: 'unit' | 'building' }> => i.kind === 'unit' || i.kind === 'building';
      const enemies = items.filter(placed).filter((i) => i.side === other);
      for (const e of enemies) expect(seen[e.y * s.map.width + e.x]).toBe(1);
      // At the start each base is out of the other's sight: hidden, while its own entities all stay.
      expect(enemies).toEqual([]);
      const own = items.filter((i) => (i.kind === 'unit' || i.kind === 'building') && i.side !== other);
      expect(own.length).toBe(all.filter((i) => (i.kind === 'unit' || i.kind === 'building') && i.side !== other).length);
    }
  });

  it('the viewer offers none, player A and player B, and redraws at once', async () => {
    const { app, $ } = page();
    app.showReplay(logReplay);
    const select = $<HTMLSelectElement>('.viewer-vision');
    expect([...select.options].map((o) => o.textContent)).toEqual(['none', 'player A', 'player B']);
    app.viewer.seek(400);
    const fogs = () => app.viewer.drawn!.items.filter((i) => i.kind === 'fog').length;
    expect(fogs()).toBe(0);
    select.value = 'a';
    select.dispatchEvent(new Event('change'));
    expect(app.viewer.currentVision).toBe(0);
    expect(fogs()).toBeGreaterThan(0);
    expect($('canvas').dataset.vision).toBe('a');
    const st = app.viewer.stateNow()!;
    const seenA = visibleCells(st, 0);
    for (const i of app.viewer.drawn!.items) if ((i.kind === 'unit' || i.kind === 'building') && i.side === 'b') expect(seenA[i.y * st.map.width + i.x]).toBe(1);
    select.value = 'b';
    select.dispatchEvent(new Event('change'));
    expect(app.viewer.currentVision).toBe(1);
    select.value = 'none';
    select.dispatchEvent(new Event('change'));
    expect(fogs()).toBe(0);
  });
});

// ---- Signed in -----------------------------------------------------------------------

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const A: Person = { id: uid(0xa2), email: 'ann@example.com' };
const B: Person = { id: uid(0xb2), email: 'bob@example.com' };
let rest: PgRest;
beforeAll(async () => {
  rest = await PgRest.start();
}, 60_000);
afterAll(async () => {
  await rest.db.close();
});

/** The account's callbacks; `first` is who the library reports first (a reload with a valid stored session reports its person). */
function account(first: Person | null = null) {
  let cb: ((p: Person | null) => void) | null = null;
  const google = vi.fn();
  const email = vi.fn();
  const deps: AccountDeps = {
    onPerson: (f) => {
      cb = f;
      f(first);
    },
    storeFor: (id) =>
      supabaseStore(
        createClient('https://auth.example.test', 'anon-key', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(id) }) as unknown as StoreClient,
        id,
      ),
    signInWithGoogle: google,
    openEmailCode: email,
  };
  return { deps, as: (p: Person | null) => cb?.(p), google, email };
}
const status = (root: HTMLElement) => root.querySelector('#save-area')?.textContent ?? '';
const fresh = async () => {
  for (const t of ['saved_replays', 'players', 'visits']) await rest.db.query(`delete from ${SCHEMA}.${t}`);
  await rest.db.query(`delete from ${SCHEMA}.bots where owner_id is not null`);
};

describe('AC-38 and AC-30: Save signed out, then the sign-in and the display name', () => {
  it('asks for a sign-in and keeps the text; after sign-in it asks for a name, refuses a taken one, and saves version 1', async () => {
    await fresh();
    await rest.addUser(B.id);
    const b = supabaseStore(createClient('https://auth.example.test', 'k', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(B.id) }) as unknown as StoreClient, B.id);
    await b.setDisplayName('Taken');
    const storage = memStore();
    const acc = account();
    const { app, $, root } = page({ storage, account: acc.deps });
    type(app.editor, 'function onTick() { /* signed out */ }');
    type($<HTMLInputElement>('#bot-name'), 'Outsider');
    click($('#save'));
    expect(status(root)).toContain(SIGN_IN_TO_SAVE);
    expect(pendingSave(storage)).toBe(true);
    click($('#save-google'));
    expect(acc.google).toHaveBeenCalled();
    click($('#save-email'));
    expect(acc.email).toHaveBeenCalled();
    // Signed in (the code panel: no reload): the save goes on, and asks for a name first.
    acc.as(A);
    await vi.waitFor(() => expect($('#display-name')).not.toBeNull());
    expect(storage.map.has(PENDING_SAVE_KEY)).toBe(false);
    $<HTMLInputElement>('#display-name').value = 'taken';
    $('#save-display-name').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect($('#display-name-error').hidden).toBe(false));
    expect($('#display-name-error').textContent).toBe('That display name is taken. Choose another.');
    expect((await rest.db.query(`select * from ${SCHEMA}.bots where owner_id = $1`, [A.id])).rows).toEqual([]);
    $<HTMLInputElement>('#display-name').value = 'no';
    $('#save-display-name').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect($('#display-name-error').textContent).toMatch(/3 to 20/));
    $<HTMLInputElement>('#display-name').value = 'Ann';
    $('#save-display-name').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Outsider, version 1.'));
    expect(app.editor.value).toBe('function onTick() { /* signed out */ }');
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(true);
    // Every M1 feature still works signed in.
    await app.run();
    expect(app.viewer.mode).toBe('replay');
  });

  it('after a sign-in that leaves the page (Google), the mark saves the kept draft on return', async () => {
    await fresh();
    const storage = memStore();
    const one = page({ storage, account: account().deps });
    type(one.app.editor, 'function onTick() { /* across the redirect */ }');
    type(one.$<HTMLInputElement>('#bot-name'), 'Traveller');
    click(one.$('#save'));
    document.body.replaceChildren();
    await rest.addUser(A.id);
    await supabaseStore(createClient('https://auth.example.test', 'k', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(A.id) }) as unknown as StoreClient, A.id).setDisplayName('Ann');
    const acc = account();
    const two = page({ storage, account: acc.deps });
    expect(two.app.editor.value).toBe('function onTick() { /* across the redirect */ }');
    acc.as(A);
    await vi.waitFor(() => expect(status(two.root)).toBe('Saved Traveller, version 1.'));
  });
});

describe('AC-31 and AC-32: versions and limits from the editor', () => {
  it('version 2 for changed text, "No changes to save" for the same, a name first for a new bot, and the 64 KB limit', async () => {
    await fresh();
    const acc = account();
    const { app, $, root } = page({ account: acc.deps });
    acc.as(A);
    await rest.addUser(A.id);
    await acc.deps.storeFor(A.id).setDisplayName('Ann');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe(NAME_FIRST));
    type($<HTMLInputElement>('#bot-name'), 'Steady');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Steady, version 1.'));
    type(app.editor, `${app.editor.value}\n// two`);
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Steady, version 2.'));
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe(NO_CHANGES));
    type(app.editor, `// ${'x'.repeat(70_000)}`);
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe(SOURCE_TOO_LONG));
    // "New bot" starts a separate bot from the same text.
    click($('#new-bot'));
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(false);
    type(app.editor, 'function onTick() {}');
    type($<HTMLInputElement>('#bot-name'), 'Second');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Second, version 1.'));
  });
});

describe('AC-33 to AC-37: My bots, Share source, saved replays, export and delete', () => {
  it('lists, opens a version, renames, shares, deletes; saved replays open in the viewer; export and delete all', async () => {
    await fresh();
    const acc = account();
    const downloads: [string, string][] = [];
    const confirms: string[] = [];
    const { app, $, root, go, location } = page({ account: acc.deps, download: (n, t) => downloads.push([n, t]), confirm: (t) => (confirms.push(t), true) });
    expect($('#my-bots-link').hidden).toBe(true);
    acc.as(A);
    expect($('#my-bots-link').hidden).toBe(false);
    await acc.deps.storeFor(A.id).setDisplayName('Ann');
    go('#/my-bots');
    await vi.waitFor(() => expect($('#bots-list').textContent).toBe(NO_BOTS));
    await vi.waitFor(() => expect($('#saved-replays').textContent).toBe(NO_REPLAYS));
    expect($('#home').hidden).toBe(true);

    go('#/');
    type($<HTMLInputElement>('#bot-name'), 'Ranger');
    type(app.editor, 'function onTick() { /* v1 */ }');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Ranger, version 1.'));
    type(app.editor, 'function onTick() { /* v2 */ }');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Ranger, version 2.'));

    // Save replay (AC-35), then a too-large one.
    app.showReplay(logReplay);
    expect($('#replay-save').hidden).toBe(false);
    $<HTMLInputElement>('#replay-label').value = 'Lost to the Rusher';
    $('#save-replay').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect($('#replay-save .save-status').textContent).toMatch(/^Saved the replay as "Lost to the Rusher"/));
    const big = JSON.parse(JSON.stringify(logReplay)) as Replay;
    big.logs = Array.from({ length: 1200 }, (_, i) => [i, 'a', 'y'.repeat(200)] as [number, 'a', string]);
    app.showReplay(big);
    $('#save-replay').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect($('#replay-save .save-status').textContent).toBe(REPLAY_TOO_LARGE));

    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    const item = $('.bot-item');
    expect(item.querySelector('h3')!.textContent).toBe('Ranger');
    expect(item.textContent).toContain('Version 2, saved');
    expect(item.querySelector('.ladder-status')!.textContent).toBe('Not in a ladder');
    const versions = item.querySelector('select') as HTMLSelectElement;
    expect([...versions.options].map((o) => o.textContent?.split(',')[0])).toEqual(['Version 2', 'Version 1']);
    versions.value = versions.options[1].value;
    click(item.querySelector('.open-version'));
    await vi.waitFor(() => expect(app.editor.value).toBe('function onTick() { /* v1 */ }'));
    expect(location.hash).toBe('#/');
    expect($('#editing-note').textContent).toBe('Editing Ranger: Save adds a version.');

    // Rename and share.
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    const it2 = $('.bot-item');
    (it2.querySelector('input[type="text"]') as HTMLInputElement).value = 'Ranger II';
    click(it2.querySelector('.rename'));
    await vi.waitFor(() => expect(it2.querySelector('h3')!.textContent).toBe('Ranger II'));
    const share = it2.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(share.checked).toBe(false);
    expect((it2.querySelector('.share-link') as HTMLElement).hidden).toBe(true);
    share.checked = true;
    share.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect((it2.querySelector('.share-link') as HTMLElement).hidden).toBe(false));
    const link = (it2.querySelector('.share-link') as HTMLAnchorElement).getAttribute('href')!;
    expect(link).toMatch(/^#\/version\/[0-9a-f-]{36}$/);

    // Saved replays: open in the viewer.
    await vi.waitFor(() => expect($('.replay-item')).not.toBeNull());
    expect($('.replay-item .replay-label').textContent).toBe('Lost to the Rusher');
    click($('.replay-item .open-replay'));
    await vi.waitFor(() => expect($('#home').hidden).toBe(false));
    expect(app.viewer.mode).toBe('replay');
    expect(app.viewer.shownReplay?.result).toEqual(logReplay.result);

    // Export (AC-36).
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    click($('#export-data'));
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    const data = JSON.parse(downloads[0][1]);
    expect(downloads[0][0]).toMatch(/^bot-ladder-export-\d{4}-\d\d-\d\d\.json$/);
    expect(data.displayName).toBe('Ann');
    expect(data.versions).toHaveLength(2);
    expect(data.savedReplays).toHaveLength(1);

    // Delete a saved replay, then the bot (with a confirmation naming what goes).
    click($('.replay-item .delete-replay'));
    await vi.waitFor(() => expect($('#saved-replays').textContent).toBe(NO_REPLAYS));
    click($('.bot-item .delete-bot'));
    await vi.waitFor(() => expect($('#bots-list').textContent).toBe(NO_BOTS));
    expect(confirms.at(-1)).toBe('Delete Ranger II? Its 2 versions, its ladder entries and the matches they played are deleted too.');
    // The editor held that bot: Save now makes a new bot rather than a version of a deleted one.
    go('#/');
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(false);

    // Delete all my data (AC-37), with a class ladder taught named in the confirmation.
    const c = createClient('https://auth.example.test', 'k', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(A.id) });
    await c.rpc('create_class_ladder', { p_name: 'Robotics club' });
    go('#/my-bots');
    await vi.waitFor(() => expect($('#bots-list').textContent).toBe(NO_BOTS));
    click($('#delete-all-data'));
    await vi.waitFor(() => expect($('#data-status').textContent).toMatch(/^Your Bot Ladder data is deleted/));
    expect(confirms.at(-1)).toContain('Robotics club (0 students)');
    expect((await rest.db.query(`select count(*)::int as n from ${SCHEMA}.players where user_id = $1`, [A.id])).rows[0]).toEqual({ n: 0 });
    expect((await rest.db.query(`select count(*)::int as n from ${SCHEMA}.ladders where owner_id = $1`, [A.id])).rows[0]).toEqual({ n: 0 });
  }, 60_000);

  it('a shared version\'s page: Not found while the bot is not shared, the source and "Open in the editor" once it is', async () => {
    await fresh();
    await rest.addUser(A.id);
    const a = account().deps.storeFor(A.id);
    const s = await a.saveNewBot('Open book', 'function onTick() { /* shared */ }');
    if (!s.ok) throw new Error(s.message);
    const acc = account();
    const { app, $, go } = page({ account: acc.deps });
    go(`#/version/${s.value.version.id}`);
    expect($('#version-source').textContent).toBe("Sign in to read a shared bot's source.");
    acc.as(B);
    await vi.waitFor(() => expect($('#version-source').textContent).toBe('Not found'));
    await a.setShareSource(s.value.bot.id, true);
    go(`#/version/${s.value.version.id}`);
    await vi.waitFor(() => expect($('#version-source pre')).not.toBeNull());
    expect($('#version-source pre').textContent).toBe('function onTick() { /* shared */ }');
    click($('#open-shared'));
    expect(app.editor.value).toBe('function onTick() { /* shared */ }');
    // Opened as a new bot of B's: Save cannot add a version to A's.
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(false);
  });
});

describe('a change of person: nothing of A\'s reaches B\'s view or B\'s next save', () => {
  it('A opens a bot and a saved replay, signs out; B signs in: the starter bot, no replay, B\'s own lists, and B\'s save is B\'s', async () => {
    await fresh();
    const storage = memStore();
    const acc = account();
    const { app, $, root, go } = page({ storage, account: acc.deps });
    acc.as(A);
    await acc.deps.storeFor(A.id).setDisplayName('Ann');
    type($<HTMLInputElement>('#bot-name'), 'Ann secret');
    type(app.editor, 'function onTick() { /* ANN-ONLY */ }');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Ann secret, version 1.'));
    app.showReplay(logReplay);
    expect(app.viewer.mode).toBe('replay');

    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect($<HTMLInputElement>('#bot-name').value).toBe('');
    expect(app.viewer.mode).toBe('empty');
    expect($('#replay-save').hidden).toBe(true);
    expect(storage.map.get(DRAFT_KEY) ?? '').not.toContain('ANN-ONLY');
    expect($('#my-bots-link').hidden).toBe(true);

    acc.as(B);
    await acc.deps.storeFor(B.id).setDisplayName('Bob');
    expect(root.textContent).not.toContain('ANN-ONLY');
    expect(root.textContent).not.toContain('Ann secret');
    go('#/my-bots');
    await vi.waitFor(() => expect($('#bots-list').textContent).toBe(NO_BOTS));
    go('#/');
    type($<HTMLInputElement>('#bot-name'), 'Bob bot');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Bob bot, version 1.'));
    const rows = (await rest.db.query<{ owner_id: string; name: string }>(`select owner_id, name from ${SCHEMA}.bots where owner_id is not null order by name`)).rows;
    expect(rows).toEqual([
      { owner_id: A.id, name: 'Ann secret' },
      { owner_id: B.id, name: 'Bob bot' },
    ]);
  });

  it('A to B with no sign-out between (another tab): the same; a draft typed signed out is kept and adopted', async () => {
    await fresh();
    const storage = memStore();
    const acc = account();
    const { app, $, root } = page({ storage, account: acc.deps });
    acc.as(A);
    await acc.deps.storeFor(A.id).setDisplayName('Ann');
    type($<HTMLInputElement>('#bot-name'), 'Ann two');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Ann two, version 1.'));
    acc.as(B);
    expect($<HTMLInputElement>('#bot-name').value).toBe('');
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(false);
    // The nearest case that already held: text typed while signed out survives a sign-in.
    acc.as(null);
    type(app.editor, 'function onTick() { /* typed signed out */ }');
    acc.as(B);
    expect(app.editor.value).toBe('function onTick() { /* typed signed out */ }');
  });

  it('a bot deleted elsewhere: Save says so rather than failing silently', async () => {
    await fresh();
    const acc = account();
    const { app, $, root } = page({ account: acc.deps });
    acc.as(A);
    await acc.deps.storeFor(A.id).setDisplayName('Ann');
    type($<HTMLInputElement>('#bot-name'), 'Short lived');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Short lived, version 1.'));
    await rest.db.query(`delete from ${SCHEMA}.bots where owner_id = $1`, [A.id]);
    type(app.editor, 'function onTick() { /* again */ }');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toMatch(/./));
    await vi.waitFor(() => expect([BOT_GONE, 'No such bot.']).toContain(status(root)));
  });
});

describe('code review, milestone 2, round 1: a change of person', () => {
  const ANN = 'function onTick() { /* ANN-PRIVATE */ }';
  const everything = (storage: { map: Map<string, string> }) => [...storage.map.values()].join('\n');
  async function annWithBot(name = 'Ann private', source = ANN) {
    await fresh();
    await rest.addUser(A.id);
    const ann = supabaseStore(createClient('https://auth.example.test', 'k', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(A.id) }) as unknown as StoreClient, A.id);
    await ann.setDisplayName('Ann');
    const s = await ann.saveNewBot(name, source);
    if (!s.ok) throw new Error(s.message);
    return { ann, bot: s.value.bot, version: s.value.version };
  }
  /** A store whose answers wait for `gate()` (an answer that arrives after a change of person). */
  function held(acc: ReturnType<typeof account>) {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const plain = acc.deps.storeFor;
    const called = new Set<string>();
    const calls: Promise<unknown>[] = [];
    acc.deps.storeFor = (id) => {
      const s = plain(id);
      const wait = <K extends keyof BotStore>(k: K) => ((...a: unknown[]) => {
        called.add(k);
        const call = gate.then(() => (s[k] as (...x: unknown[]) => unknown)(...a));
        calls.push(call);
        return call;
      }) as BotStore[K];
      return { ...s, readSource: wait('readSource'), saveNewBot: wait('saveNewBot'), openSavedReplay: wait('openSavedReplay') };
    };
    return { release: () => release(), called, done: () => Promise.all(calls) };
  }

  it('R2.1-1: A opens a saved bot from "My bots" on a page that held no draft and signs out; B signs in and gets nothing of hers', async () => {
    await annWithBot();
    const storage = memStore();
    const acc = account();
    const { app, $, go, root } = page({ storage, account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    click($('.open-version'));
    await vi.waitFor(() => expect(app.editor.value).toBe(ANN));
    expect($('#editing-note').textContent).toBe('Editing Ann private: Save adds a version.');
    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect($<HTMLInputElement>('#bot-name').value).toBe('');
    expect(storage.map.get(DRAFT_KEY) ?? '').not.toContain('ANN-PRIVATE');
    // Opened and left unchanged, it is in the database already: nothing is kept in the browser (R2.2-3).
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    acc.as(B);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(root.textContent).not.toContain('Ann private');
    expect(everything(storage)).not.toContain('ANN-PRIVATE');
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
  });

  it('R2.1-1: A types into the starter signed in and signs out; B gets the starter', async () => {
    await fresh();
    const storage = memStore();
    const acc = account();
    const { app } = page({ storage, account: acc.deps });
    acc.as(A);
    type(app.editor, ANN);
    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    acc.as(B);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(everything(storage)).not.toContain('ANN-PRIVATE');
  });

  it('R2.1-1: a saved replay A opened leaves with her: the viewer, the result and the console are cleared, and B is not offered it', async () => {
    const { ann } = await annWithBot();
    await ann.saveReplay('Ann replay', logReplay);
    const acc = account();
    const { app, $, go } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.replay-item .open-replay')).not.toBeNull());
    click($('.replay-item .open-replay'));
    await vi.waitFor(() => expect($('#home').hidden).toBe(false));
    expect(app.viewer.mode).toBe('replay');
    expect($('#bot-console').children.length).toBeGreaterThan(0);
    acc.as(null);
    expect(app.viewer.mode).toBe('empty');
    expect($('#bot-console').children.length).toBe(0);
    expect($('#result').hidden).toBe(true);
    acc.as(B);
    expect(app.viewer.mode).toBe('empty');
    expect($('#replay-save').hidden).toBe(true);
  });

  it('R2.1-1: answers asked for by A that arrive after B signed in are dropped: Open in editor, Open (replay), Save', async () => {
    const { ann } = await annWithBot('Ann late');
    await ann.saveReplay('Ann replay', logReplay);
    const acc = account();
    const { release, called, done } = held(acc);
    const { app, $, go, root } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    await vi.waitFor(() => expect($('.replay-item .open-replay')).not.toBeNull());
    click($('.open-version'));
    click($('.replay-item .open-replay'));
    go('#/');
    type($<HTMLInputElement>('#bot-name'), 'Ann new');
    click($('#save'));
    // Each answer is asked for and on its way when the person changes.
    await vi.waitFor(() => expect([...called].sort()).toEqual(['openSavedReplay', 'readSource', 'saveNewBot']));
    acc.as(B);
    release();
    // R2.F1-5 (1): the held answers themselves, not the clock.
    await done();
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(app.viewer.mode).toBe('empty');
    expect(status(root)).toBe('');
    expect(root.textContent).not.toContain('Ann late');
    expect($<HTMLInputElement>('#bot-name').readOnly).toBe(false);
  });

  it('R2.1-2: nobody reported (a sign-out, or a session that could not be refreshed) sets the draft aside; the same person gets it back, another deletes it', async () => {
    const { bot: b } = await annWithBot('Kept');
    const storage = memStore();
    const edited = 'function onTick() { /* ANN-PRIVATE, unsaved edits */ }';
    // A reload with a stored draft of A's: the library reports nobody first (an expired token, no sign-in server).
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: edited, bot: b, name: b.name, owner: A.id }));
    const acc = account();
    const { app, $ } = page({ storage, account: acc.deps });
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(storage.map.get(ASIDE_KEY)).toContain('unsaved edits');
    acc.as(A);
    expect(app.editor.value).toBe(edited);
    expect($('#editing-note').textContent).toBe('Editing Kept: Save adds a version.');
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    // Sign out and in again as the same person: the text comes back.
    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    acc.as(A);
    expect(app.editor.value).toBe(edited);
    // Another person: it is deleted.
    acc.as(null);
    acc.as(B);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(everything(storage)).not.toContain('unsaved edits');
    acc.as(A);
    expect(app.editor.value).toBe(STARTER_BOT);
  });

  it('R2.1-2: text typed signed out is adopted at sign-in (so it is set aside at the next sign-out); the same person reported twice changes nothing', async () => {
    await fresh();
    const storage = memStore();
    const acc = account();
    const { app, $ } = page({ storage, account: acc.deps });
    type(app.editor, 'function onTick() { /* typed signed out */ }');
    acc.as(A);
    expect(app.editor.value).toBe('function onTick() { /* typed signed out */ }');
    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    acc.as(A);
    expect(app.editor.value).toBe('function onTick() { /* typed signed out */ }');
    // The same person again (the tab became visible): a half-typed display name survives.
    await acc.deps.storeFor(A.id).displayName();
    type($<HTMLInputElement>('#bot-name'), 'Twice');
    click($('#save'));
    await vi.waitFor(() => expect($('#display-name')).not.toBeNull());
    $<HTMLInputElement>('#display-name').value = 'Ann_half';
    acc.as(A);
    expect($<HTMLInputElement>('#display-name').value).toBe('Ann_half');
  });

  it('R2.1-4: a change of person while the display-name form is open does not leave Save dead', async () => {
    await fresh();
    const storage = memStore();
    const acc = account();
    const { $, root } = page({ storage, account: acc.deps });
    acc.as(A);
    type($<HTMLInputElement>('#bot-name'), 'First');
    click($('#save'));
    await vi.waitFor(() => expect($('#display-name')).not.toBeNull());
    acc.as(null);
    expect($('#display-name')).toBeNull();
    click($('#save'));
    expect(status(root)).toContain(SIGN_IN_TO_SAVE);
    acc.as(A);
    // Her name comes back with her set-aside draft; the Save pressed signed out was for other text (R2.2-6 (2)).
    expect($<HTMLInputElement>('#bot-name').value).toBe('First');
    expect(pendingSave(storage)).toBe(false);
    click($('#save'));
    await vi.waitFor(() => expect($('#display-name')).not.toBeNull());
    $<HTMLInputElement>('#display-name').value = 'Ann';
    $('#save-display-name').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved First, version 1.'));
  });
});

describe('code review, milestone 2, round 1: the minors', () => {
  it('R2.1-5: Open in editor asks before it replaces unsaved text, and not when the text is the version opened', async () => {
    const { ann, bot: b } = await annWithBotFor();
    await ann.saveVersion(b.id, 'function onTick() { /* v2 */ }');
    const asked: string[] = [];
    let answer = false;
    const acc = account();
    const { app, $, go } = page({ account: acc.deps, confirm: (t) => (asked.push(t), answer) });
    acc.as(A);
    type(app.editor, 'function onTick() { /* unsaved */ }');
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    click($('.open-version'));
    await vi.waitFor(() => expect(asked).toEqual([OPEN_CONFIRM]));
    expect(app.editor.value).toBe('function onTick() { /* unsaved */ }');
    answer = true;
    click($('.open-version'));
    await vi.waitFor(() => expect(app.editor.value).toBe('function onTick() { /* v2 */ }'));
    expect(asked).toHaveLength(2);
    // The text is the version opened: opening another version asks nothing.
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    const select = $('.bot-item select') as HTMLSelectElement;
    select.selectedIndex = 1;
    click($('.open-version'));
    await vi.waitFor(() => expect(app.editor.value).toBe('function onTick() { /* 1 */ }'));
    expect(asked).toHaveLength(2);
  });

  it('R2.1-6: renaming the bot open in the editor keeps it open, under the new name; Save adds its next version', async () => {
    const { bot: b } = await annWithBotFor('Alpha');
    const acc = account();
    const { app, $, go, root } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    click($('.open-version'));
    await vi.waitFor(() => expect($('#editing-note').textContent).toBe('Editing Alpha: Save adds a version.'));
    type(app.editor, 'function onTick() { /* edited */ }');
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    ($('.bot-item input[type="text"]') as HTMLInputElement).value = 'Beta';
    click($('.bot-item .rename'));
    await vi.waitFor(() => expect($('.bot-item h3').textContent).toBe('Beta'));
    go('#/');
    expect($('#editing-note').textContent).toBe('Editing Beta: Save adds a version.');
    expect($<HTMLInputElement>('#bot-name').value).toBe('Beta');
    expect(app.editor.value).toBe('function onTick() { /* edited */ }');
    click($('#save'));
    await vi.waitFor(() => expect(status(root)).toBe('Saved Beta, version 2.'));
    expect((await rest.db.query(`select count(*)::int as n from ${SCHEMA}.bot_versions where bot_id = $1`, [b.id])).rows[0]).toEqual({ n: 2 });
  });

  it('R2.1-7: when the ladders taught cannot be read, "Delete all my data" shows the reason and asks nothing', async () => {
    await annWithBotFor();
    const acc = account();
    const plain = acc.deps.storeFor;
    acc.deps.storeFor = (id) => ({ ...plain(id), taughtLadders: async () => ({ ok: false as const, message: 'Could not reach Bot Ladder. Check your connection and try again.' }) });
    const asked: string[] = [];
    const { $, go } = page({ account: acc.deps, confirm: (t) => (asked.push(t), true) });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    click($('#delete-all-data'));
    await vi.waitFor(() => expect($('#data-status').textContent).toBe('Could not reach Bot Ladder. Check your connection and try again.'));
    expect(asked).toEqual([]);
    expect((await rest.db.query(`select count(*)::int as n from ${SCHEMA}.bots where owner_id = $1`, [A.id])).rows[0]).toEqual({ n: 1 });
  });

  it('R2.1-8 (1): the save-after-sign-in mark expires, and Reset and New bot clear it', async () => {
    const storage = memStore();
    const now = Date.now();
    markPendingSave(storage, true, now - PENDING_SAVE_MS - 1);
    expect(pendingSave(storage, now)).toBe(false);
    markPendingSave(storage, true, now - 1000);
    expect(pendingSave(storage, now)).toBe(true);
    storage.setItem(PENDING_SAVE_KEY, '1');
    expect(pendingSave(storage)).toBe(false);
    // An old mark is not acted on at the next sign-in.
    await fresh();
    await rest.addUser(A.id);
    const acc = account();
    // R2.F1-5 (1): a save starts by asking the store for the display name, at once; so no call means no save.
    const plain = acc.deps.storeFor;
    const calls: string[] = [];
    acc.deps.storeFor = (id) => {
      const st = plain(id);
      return { ...st, displayName: () => (calls.push('displayName'), st.displayName()), saveNewBot: (n, src) => (calls.push('saveNewBot'), st.saveNewBot(n, src)) };
    };
    const { app, $, root } = page({ storage, account: acc.deps });
    type(app.editor, 'function onTick() { /* left behind */ }');
    markPendingSave(storage, true, now - PENDING_SAVE_MS - 1);
    acc.as(A);
    expect(calls).toEqual([]);
    expect(status(root)).toBe('');
    // Reset and New bot clear a fresh mark.
    acc.as(null);
    click($('#save'));
    expect(pendingSave(storage)).toBe(true);
    click($('#reset-starter'));
    expect(pendingSave(storage)).toBe(false);
    click($('#save'));
    click($('#new-bot'));
    expect(pendingSave(storage)).toBe(false);
  });

  it('R2.1-8 (3): a bot left with no version has nothing to open', async () => {
    await fresh();
    await rest.addUser(A.id);
    await rest.db.query(`insert into ${SCHEMA}.bots (owner_id, name) values ($1, 'Empty')`, [A.id]);
    const acc = account();
    const { $, go } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    expect($('.bot-item').textContent).toContain('No version');
    expect($('.bot-item .open-version')).toBeNull();
    expect($('.bot-item .delete-bot')).not.toBeNull();
  });

  it('R2.1-8 (5): a match run signed out in a build with sign-in offers no Save replay', async () => {
    const acc = account();
    const { app, $ } = page({ account: acc.deps });
    app.showReplay(logReplay);
    expect(app.viewer.mode).toBe('replay');
    expect($('#replay-save').hidden).toBe(true);
    expect($('#save-replay')).toBeNull();
  });

  it('AC-38: "Email code" under Save opens the top bar\'s email form after the click has finished, and focuses it when it is open', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div id="signin"><button class="hw-signin-magic" aria-expanded="false">Email code</button><form hidden><input type="email"></form></div>';
    document.body.append(root);
    const button = root.querySelector('button')!;
    const input = root.querySelector('input')!;
    let clicks = 0;
    button.addEventListener('click', () => {
      clicks++;
      button.setAttribute('aria-expanded', 'true');
    });
    const later: (() => void)[] = [];
    openEmailPanel(root, (f) => later.push(f));
    expect(clicks).toBe(0);
    later.shift()!();
    expect(clicks).toBe(1);
    openEmailPanel(root, (f) => f());
    expect(clicks).toBe(1);
    expect(document.activeElement).toBe(input);
    openEmailPanel(document.createElement('div'), (f) => f());
    openEmailPanel(root);
    await new Promise((r) => setTimeout(r, 0));
    expect(clicks).toBe(1);
  });
});

async function annWithBotFor(name = 'Plain') {
  await fresh();
  await rest.addUser(A.id);
  const ann = supabaseStore(createClient('https://auth.example.test', 'k', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, accessToken: async () => tokenFor(A.id) }) as unknown as StoreClient, A.id);
  await ann.setDisplayName('Ann');
  const s = await ann.saveNewBot(name, 'function onTick() { /* 1 */ }');
  if (!s.ok) throw new Error(s.message);
  return { ann, bot: s.value.bot };
}

describe('code review, milestone 2, round 2', () => {
  async function withBot(name = 'Xbot', source = 'function onTick() { /* 1 */ }') {
    await fresh();
    await rest.addUser(A.id);
    await rest.addUser(B.id);
    const ann = account().deps.storeFor(A.id);
    await ann.setDisplayName('Ann');
    const r = await ann.saveNewBot(name, source);
    if (!r.ok) throw new Error(r.message);
    return { ann, bot: r.value.bot };
  }
  /** A store for everyone whose `k` answers wait for the returned release; `done` is the held answers, once given. */
  function holding<K extends keyof BotStore>(acc: ReturnType<typeof account>, k: K) {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const plain = acc.deps.storeFor;
    const calls: Promise<unknown>[] = [];
    acc.deps.storeFor = (id) => {
      const st = plain(id);
      return { ...st, [k]: (...a: unknown[]) => {
        const call = gate.then(() => (st[k] as (...x: unknown[]) => unknown)(...a));
        calls.push(call);
        return call;
      } } as BotStore;
    };
    return { release: () => release(), asked: () => calls.length > 0, done: () => Promise.all(calls) };
  }

  it('R2.1-1: a match of A still running when she signs out is not shown to the next person, and B is not offered it', async () => {
    await fresh();
    await rest.addUser(A.id);
    await rest.addUser(B.id);
    const acc = account();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: RunMatch = (req) => ({ done: gate.then(() => runRequest(factory, { type: 'run', ...req })), cancel: () => {} });
    const { app, $ } = page({ account: acc.deps, runMatch: slow });
    acc.as(A);
    type(app.editor, 'function onTick(view, api) { if (view.tick < 2) api.log("ANN-LOG"); }');
    const running = app.run();
    acc.as(null);
    acc.as(B);
    release();
    await running;
    expect(app.viewer.mode).toBe('empty');
    expect($('#bot-console').textContent).not.toContain('ANN-LOG');
    expect($('#result').hidden).toBe(true);
    expect($('#replay-save').hidden).toBe(true);
    expect($<HTMLButtonElement>('#run').disabled).toBe(false);
    // The case to keep: a match run signed out stays for the person who signs in, and they may save it.
    const after = page({ account: account().deps });
    await after.app.run();
    expect(after.app.viewer.mode).toBe('replay');
  });

  it('R2.1-1: a load error of A does not stay under the starter bot', async () => {
    await fresh();
    const acc = account();
    const { app, $ } = page({ account: acc.deps });
    acc.as(A);
    type(app.editor, 'function onTick() {}\nvar annPlan = ;');
    await app.run();
    expect($('#editor-error').hidden).toBe(false);
    acc.as(null);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect($('#editor-error').hidden).toBe(true);
    expect(app.editor.hasAttribute('aria-invalid')).toBe(false);
  });

  it('R6b.1-5 (7), M13: a practice match asks the worker for its dropped commands (AC-95, AC-96)', async () => {
    const asked: Parameters<RunMatch>[0][] = [];
    const { app } = page({ runMatch: (req) => (asked.push(req), { done: runRequest(factory, { type: 'run', ...req }), cancel: () => {} }) });
    await app.run();
    expect(asked).toHaveLength(1);
    expect(asked[0].drops).toBe(true);
  });

  it('R6b.1-5 (3): the starter is pinned by its hash, so changing it fails here until its old hash is in PAST_STARTER_SHAS', () => {
    const shipped = '6c4842a3f0bd476b83881baff8cfc1f65261077966d0777509644f6b1a615b7b';
    const now = sha256(STARTER_BOT);
    if (now !== shipped) {
      expect.fail(`STARTER_BOT changed: add the old hash ${shipped} to PAST_STARTER_SHAS (src/ui/starter.ts), then pin the new one, ${now}, here`);
    }
    expect(PAST_STARTER_SHAS).not.toContain(now);
  });

  it('R6a.2-4: a stored draft that holds an older release\'s starter untouched is the starter: no question over it, and the kept text comes back', () => {
    expect(PAST_STARTER_SHAS).toContain(sha256(STARTER_1708872));
    expect(PAST_STARTER_SHAS).not.toContain(sha256(STARTER_BOT));
    const kept = 'function onTick() { /* ANN-KEPT */ }';
    for (const starter of [STARTER_BOT, STARTER_1708872]) {
      const storage = memStore();
      // As a sign-out leaves them: the person's text set aside, the starter in the draft with its hash as loaded.
      storage.setItem(ASIDE_KEY, JSON.stringify({ source: kept, bot: null, name: '', owner: A.id, loaded: null }));
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: starter, bot: null, name: '', owner: null, loaded: sha256(starter) }));
      const asked: string[] = [];
      const acc = account();
      const { app } = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), true) });
      expect(app.editor.value, 'the current starter at load').toBe(STARTER_BOT);
      expect(JSON.parse(storage.map.get(DRAFT_KEY)!).source).toBe(STARTER_BOT);
      acc.as(A);
      expect(asked).toEqual([]);
      expect(app.editor.value).toBe(kept);
    }
    // An old starter set aside (a sign-out over it) is nothing to put back: it is dropped at load.
    const storage = memStore();
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: STARTER_1708872, bot: null, name: '', owner: A.id, loaded: null }));
    const acc = account();
    const asked: string[] = [];
    const { app } = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), true) });
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    acc.as(A);
    expect(asked).toEqual([]);
    expect(app.editor.value).toBe(STARTER_BOT);
  });

  it('R2.F2-3 (3): the kept line is shown before its text is written, so a screen reader announces it', async () => {
    const { bot: b } = await withBot('Old bot');
    const storage = memStore();
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* D1 */ }', bot: b, name: b.name, owner: A.id }));
    const acc = account();
    const { app, $ } = page({ storage, account: acc.deps, confirm: () => false });
    type(app.editor, 'function onTick() { /* X */ }');
    // Whether the line was hidden at the moment its text was written (a setter on the element itself).
    const writes: boolean[] = [];
    const text = $('#kept-text');
    const own = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!;
    Object.defineProperty(text, 'textContent', {
      get: () => own.get!.call(text),
      set: (v: string) => {
        if (v) writes.push($('#kept-note').hidden);
        own.set!.call(text, v);
      },
    });
    acc.as(A);
    expect(writes).toEqual([false]);
    expect($('#kept-text').textContent).toBe(KEPT_NOTE);
  });

  it('R2.2-2, R2.F1-1: text set aside while nobody was reported is settled when its owner is back over other text: asked, and Cancel keeps it under the editor', async () => {
    const { bot: b } = await withBot('Old bot');
    for (const answer of [false, true]) {
      const storage = memStore();
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* D1 */ }', bot: b, name: b.name, owner: A.id }));
      const asked: string[] = [];
      const acc = account();
      const { app, $ } = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), t === ASIDE_CONFIRM ? answer : true) });
      expect(storage.map.get(ASIDE_KEY)).toContain('D1');
      type(app.editor, 'function onTick() { /* X */ }');
      acc.as(A);
      expect(asked).toEqual([ASIDE_CONFIRM]);
      asked.length = 0;
      if (answer) {
        expect(storage.map.has(ASIDE_KEY)).toBe(false);
        expect(app.editor.value).toBe('function onTick() { /* D1 */ }');
        expect($('#editing-note').textContent).toBe('Editing Old bot: Save adds a version.');
        expect($('#kept-note').hidden).toBe(true);
      } else {
        // R2.F1-1: no answer deletes the kept text; the line offers it, and records that it did.
        expect(app.editor.value).toBe('function onTick() { /* X */ }');
        expect(storage.map.get(ASIDE_KEY)).toContain('D1');
        expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered).toBe(true);
        expect($('#kept-note').hidden).toBe(false);
        expect($('#kept-text').textContent).toBe(KEPT_NOTE);
        // R2.F1-4 (2): a reload shows the line again and asks nothing.
        document.body.replaceChildren();
        // A reload with her session stored: the library reports her first.
        const r = page({ storage, account: account(A).deps, confirm: (t) => (asked.push(t), true) });
        expect(asked).toEqual([]);
        expect(r.$('#kept-note').hidden).toBe(false);
        expect(r.app.editor.value).toBe('function onTick() { /* X */ }');
        document.body.replaceChildren();
      }
      // After a reset and a reload, the starter is replaced only by text still kept (Cancel kept it; OK used it).
      const cur = page({ storage, account: account(A).deps });
      click(cur.$('#reset-starter'));
      document.body.replaceChildren();
      const next = page({ storage, account: account(A).deps });
      expect(next.app.editor.value).toBe(answer ? STARTER_BOT : 'function onTick() { /* D1 */ }');
      document.body.replaceChildren();
    }
  });

  it('R2.2-3: only unsaved text is kept at a sign-out, and a reload still knows what was opened', async () => {
    await withBot('Kept', 'function onTick() { /* KEPT-1 */ }');
    const storage = memStore();
    const acc = account();
    const one = page({ storage, account: acc.deps });
    acc.as(A);
    one.go('#/my-bots');
    await vi.waitFor(() => expect(one.$('.open-version')).not.toBeNull());
    click(one.$('.open-version'));
    await vi.waitFor(() => expect(one.app.editor.value).toContain('KEPT-1'));
    document.body.replaceChildren();
    // A reload (the stored session reports her first), then a sign-out: the version is unchanged, so nothing is kept.
    const acc2 = account(A);
    const two = page({ storage, account: acc2.deps });
    expect(two.app.editor.value).toContain('KEPT-1');
    acc2.as(null);
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    expect([...storage.map.values()].join('\n')).not.toContain('KEPT-1');
    // The nearest case: changed text is kept, and comes back.
    acc2.as(A);
    two.go('#/my-bots');
    await vi.waitFor(() => expect(two.$('.open-version')).not.toBeNull());
    click(two.$('.open-version'));
    await vi.waitFor(() => expect(two.app.editor.value).toContain('KEPT-1'));
    type(two.app.editor, 'function onTick() { /* KEPT-1, edited */ }');
    acc2.as(null);
    expect(storage.map.get(ASIDE_KEY)).toContain('edited');
    acc2.as(A);
    expect(two.app.editor.value).toBe('function onTick() { /* KEPT-1, edited */ }');
  });

  it('R2.2-4: a second tab that changed nothing does not write over the stored draft', async () => {
    await fresh();
    const storage = memStore();
    const acc1 = account();
    const acc2 = account();
    const t1 = page({ storage, account: acc1.deps });
    const t2 = page({ storage, account: acc2.deps });
    type(t1.app.editor, 'function onTick() { /* X in tab 1 */ }');
    acc1.as(A);
    acc2.as(A);
    expect(storage.map.get(DRAFT_KEY)).toContain('X in tab 1');
    // Signed in in both, her draft in both; out and in again.
    expect(t2.app.editor.value).toBe(STARTER_BOT);
    acc1.as(null);
    acc2.as(null);
    acc1.as(A);
    acc2.as(A);
    expect(t1.app.editor.value).toBe('function onTick() { /* X in tab 1 */ }');
    expect(storage.map.get(DRAFT_KEY)).toContain('X in tab 1');
  });

  it('R2.2-5: a save answered after "New bot" does not tie the editor back to the saved bot', async () => {
    await withBot('Xbot');
    const acc = account();
    const { release, asked } = holding(acc, 'saveVersion');
    const { app, $, go, root } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    click($('.open-version'));
    await vi.waitFor(() => expect($('#editing-note').textContent).toBe('Editing Xbot: Save adds a version.'));
    type(app.editor, 'function onTick() { /* Xbot v2 */ }');
    click($('#save'));
    await vi.waitFor(() => expect(asked()).toBe(true));
    click($('#new-bot'));
    type($<HTMLInputElement>('#bot-name'), 'Other');
    type(app.editor, 'function onTick() { /* other bot */ }');
    release();
    await vi.waitFor(() => expect(status(root)).toBe('Saved Xbot, version 2.'));
    expect($('#editing-note').textContent).toBe('A new bot: Save names it and keeps version 1.');
    expect($<HTMLInputElement>('#bot-name').value).toBe('Other');
  });

  it('R2.2-6 (1): a "Delete all my data" answered after B signed in does not let go of B\'s open bot', async () => {
    await withBot('Ann bot');
    const bob = account().deps.storeFor(B.id);
    await bob.setDisplayName('Bob');
    await bob.saveNewBot('Bob bot', 'function onTick() { /* bob */ }');
    const acc = account();
    const { release, asked, done } = holding(acc, 'deleteMyData');
    const { $, go } = page({ account: acc.deps });
    acc.as(A);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.bot-item')).not.toBeNull());
    click($('#delete-all-data'));
    await vi.waitFor(() => expect(asked()).toBe(true));
    acc.as(B);
    go('#/my-bots');
    await vi.waitFor(() => expect($('.open-version')).not.toBeNull());
    click($('.open-version'));
    await vi.waitFor(() => expect($('#editing-note').textContent).toBe('Editing Bob bot: Save adds a version.'));
    release();
    // The page's own handler of the answer runs before this await returns: it was attached first (R2.3-7 (1)).
    await done();
    expect($('#editing-note').textContent).toBe('Editing Bob bot: Save adds a version.');
  });

  it('R2.2-6 (3) and (6): after a save, or "No changes to save" and a reload, opening another version asks nothing', async () => {
    await fresh();
    await rest.addUser(A.id);
    await account().deps.storeFor(A.id).setDisplayName('Ann');
    const storage = memStore();
    const asked: string[] = [];
    const confirm = (t: string) => (asked.push(t), true);
    const openOldest = async (pg: ReturnType<typeof page>) => {
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      const select = pg.$('.bot-item select') as HTMLSelectElement;
      select.selectedIndex = select.options.length - 1;
      click(pg.$('.open-version'));
      await vi.waitFor(() => expect(pg.app.editor.value).toBe('function onTick() { /* fresh 1 */ }'));
    };
    const acc = account();
    const one = page({ storage, account: acc.deps, confirm });
    acc.as(A);
    type(one.$<HTMLInputElement>('#bot-name'), 'Fresh');
    type(one.app.editor, 'function onTick() { /* fresh 1 */ }');
    click(one.$('#save'));
    await vi.waitFor(() => expect(status(one.root)).toBe('Saved Fresh, version 1.'));
    type(one.app.editor, 'function onTick() { /* fresh 2 */ }');
    click(one.$('#save'));
    await vi.waitFor(() => expect(status(one.root)).toBe('Saved Fresh, version 2.'));
    // (3) The text is version 2, just saved: opening version 1 asks nothing.
    await openOldest(one);
    expect(asked).toEqual([]);
    // Back to version 2's text, saved; then a draft that does not know its hash (kept before this fix).
    type(one.app.editor, 'function onTick() { /* fresh 2 */ }');
    const kept = JSON.parse(storage.map.get(DRAFT_KEY)!) as Record<string, unknown>;
    delete kept.loaded;
    storage.setItem(DRAFT_KEY, JSON.stringify(kept));
    document.body.replaceChildren();
    // (6) After a reload the page does not know the text is saved, until "No changes to save" tells it.
    const two = page({ storage, account: account(A).deps, confirm });
    click(two.$('#save'));
    await vi.waitFor(() => expect(status(two.root)).toBe(NO_CHANGES));
    document.body.replaceChildren();
    const three = page({ storage, account: account(A).deps, confirm });
    await openOldest(three);
    expect(asked).toEqual([]);
  });

  it('R2.2-6 (2): a Save pressed signed out on other text does not save the draft that comes back to its owner', async () => {
    const { bot: b } = await withBot('Xbot');
    const storage = memStore();
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* half done */ }', bot: b, name: b.name, owner: A.id }));
    const acc = account();
    // A save starts by asking for the display name, at once: no call is the proof that none started (R2.3-7 (1)).
    const plain = acc.deps.storeFor;
    const calls: string[] = [];
    acc.deps.storeFor = (id) => {
      const st = plain(id);
      return { ...st, displayName: () => (calls.push('displayName'), st.displayName()) };
    };
    const { app, $, root } = page({ storage, account: acc.deps });
    expect(app.editor.value).toBe(STARTER_BOT);
    click($('#save'));
    expect(pendingSave(storage)).toBe(true);
    acc.as(A);
    expect(app.editor.value).toBe('function onTick() { /* half done */ }');
    expect(calls).toEqual([]);
    expect(status(root)).toBe('');
    expect((await rest.db.query(`select count(*)::int as n from ${SCHEMA}.bot_versions where bot_id = $1`, [b.id])).rows[0]).toEqual({ n: 1 });
  });

  it('R2.2-6 (5): with the whole match listed, moving the tick moves the marks and keeps the lines', () => {
    const { app, $ } = page();
    app.showReplay(logReplay);
    const first = $('#bot-console').children[0];
    app.console.showTick(1);
    expect($('#bot-console').children[0]).toBe(first);
    expect($('#bot-console li.console-now')?.textContent).toMatch(/^Tick 1:/);
    app.console.showTick(0);
    expect($('#bot-console').children[0]).toBe(first);
  });
});

describe('code review, milestone 2, round 3: the fix after the ruling', () => {
  const HALF = 'function onTick() { /* HALF-DONE */ }';
  const NEW = 'function onTick() { /* NEW-BOT */ }';
  const everything = (storage: { map: Map<string, string> }) => [...storage.map.values()].join('\n');
  const newBotRows = async () => (await rest.db.query(`select source from ${SCHEMA}.bot_versions where source like '%NEW-BOT%'`)).rows;

  /** A store for everyone whose answers of `keys` wait for the returned release; `done` is the held answers, once given. */
  function holdingAll(acc: ReturnType<typeof account>, keys: (keyof BotStore)[]) {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const plain = acc.deps.storeFor;
    const calls: Promise<unknown>[] = [];
    acc.deps.storeFor = (id) => {
      const st = plain(id);
      const held: Record<string, unknown> = { ...st };
      for (const k of keys) {
        held[k] = (...a: unknown[]) => {
          const call = gate.then(() => (st[k] as (...x: unknown[]) => unknown)(...a));
          calls.push(call);
          return call;
        };
      }
      return held as unknown as BotStore;
    };
    return { release: () => release(), asked: () => calls.length > 0, done: () => Promise.all(calls) };
  }

  /** The library's first report held back, as the real one is until the stored session is read (R2.3-2). */
  function lateAccount() {
    let cb: ((p: Person | null) => void) | null = null;
    const a = account();
    a.deps.onPerson = (f) => {
      cb = f;
    };
    return { deps: a.deps, as: (p: Person | null) => cb?.(p) };
  }

  async function ann(o: { displayName?: boolean; bots?: [string, string][] } = {}) {
    await fresh();
    await rest.addUser(A.id);
    await rest.addUser(B.id);
    const st = account().deps.storeFor(A.id);
    if (o.displayName !== false) await st.setDisplayName('Ann');
    const bots: { id: string; name: string }[] = [];
    for (const [name, source] of o.bots ?? []) {
      const r = await st.saveNewBot(name, source);
      if (!r.ok) throw new Error(r.message);
      bots.push(r.value.bot);
    }
    return bots;
  }

  /**
   * Ann, signed in, types a new bot ("Half done") and signs out, so it is set aside. Signed out, she types another and
   * presses Save, and is told it is saved as soon as she is signed in. `confirm` answers every question and records it
   * with the status line shown at that moment.
   */
  async function asideThenSave(o: { answer: (t: string) => boolean; name?: string; source?: string; displayName?: boolean; hold?: (keyof BotStore)[] }) {
    await ann({ displayName: o.displayName });
    const storage = memStore();
    const acc = account();
    const hold = o.hold ? holdingAll(acc, o.hold) : null;
    const asked: { text: string; status: string }[] = [];
    const pg = page({ storage, account: acc.deps, confirm: (t) => (asked.push({ text: t, status: status(pg.root) }), o.answer(t)) });
    acc.as(A);
    type(pg.$<HTMLInputElement>('#bot-name'), 'Half done');
    type(pg.app.editor, HALF);
    acc.as(null);
    expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
    type(pg.$<HTMLInputElement>('#bot-name'), o.name ?? 'New bot');
    type(pg.app.editor, o.source ?? NEW);
    click(pg.$('#save'));
    expect(status(pg.root)).toContain(SIGN_IN_TO_SAVE);
    return { ...pg, acc, storage, asked, hold };
  }

  it('R2.3-1: a Save pressed signed out is kept when the person has text set aside, whatever they answer; the question comes after the save', async () => {
    for (const answer of [true, false]) {
      const { app, $, root, acc, storage, asked } = await asideThenSave({ answer: () => answer });
      acc.as(A);
      await vi.waitFor(() => expect(asked).toHaveLength(1));
      expect(asked[0]).toEqual({ text: SAVED_ASIDE_CONFIRM, status: 'Saved New bot, version 1.' });
      expect(status(root)).toBe('Saved New bot, version 1.');
      expect(await newBotRows()).toHaveLength(1);
      // Cancel keeps the kept text under the editor (R2.F1-1); OK puts it back.
      expect(storage.map.has(ASIDE_KEY)).toBe(!answer);
      expect($('#kept-note').hidden).toBe(answer);
      if (answer) {
        expect(app.editor.value).toBe(HALF);
        expect($<HTMLInputElement>('#bot-name').value).toBe('Half done');
        expect($('#editing-note').textContent).toBe('A new bot: Save names it and keeps version 1.');
        expect(JSON.parse(storage.map.get(DRAFT_KEY)!)).toMatchObject({ source: HALF, owner: A.id });
      } else {
        expect(app.editor.value).toBe(NEW);
        expect($('#editing-note').textContent).toBe('Editing New bot: Save adds a version.');
        expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
      }
      document.body.replaceChildren();
    }
  });

  it('R2.3-1: a refused save (no bot name, the 64 KB limit) asks nothing and keeps both texts; "Put it back" asks over unsaved text', async () => {
    const LONG = `${NEW}\n// ${'x'.repeat(66_000)}`;
    for (const [name, source, refusal] of [['', NEW, NAME_FIRST], ['Too long', LONG, SOURCE_TOO_LONG]] as const) {
      const putBack = [false, true];
      const { app, $, root, acc, storage, asked } = await asideThenSave({ answer: (t) => (t === PUT_BACK_CONFIRM ? putBack.shift()! : true), name, source });
      acc.as(A);
      await vi.waitFor(() => expect($('#kept-note').hidden).toBe(false));
      expect(status(root)).toBe(refusal);
      expect(asked).toEqual([]);
      expect(app.editor.value).toBe(source);
      expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
      expect(await newBotRows()).toEqual([]);
      expect($('#kept-note').textContent).toBe(`${KEPT_NOTE} Put it back Delete it`);
      // The editor's text is not saved, so "Put it back" asks; Cancel keeps both, OK puts the kept text back.
      click($('#put-back'));
      expect(asked.map((x) => x.text)).toEqual([PUT_BACK_CONFIRM]);
      expect(app.editor.value).toBe(source);
      expect($('#kept-note').hidden).toBe(false);
      click($('#put-back'));
      expect(app.editor.value).toBe(HALF);
      expect($<HTMLInputElement>('#bot-name').value).toBe('Half done');
      expect(storage.map.has(ASIDE_KEY)).toBe(false);
      expect($('#kept-note').hidden).toBe(true);
      document.body.replaceChildren();
    }
  });

  it('R2.3-1: Reset pressed while the save runs: the save is refused, and the page does not say "Your bot is saved"', async () => {
    const { app, $, root, acc, asked, storage, hold } = await asideThenSave({ answer: () => true, hold: ['displayName'] });
    acc.as(A);
    await vi.waitFor(() => expect(hold!.asked()).toBe(true));
    click($('#reset-starter'));
    expect(asked.map((x) => x.text)).toEqual([RESET_CONFIRM]);
    hold!.release();
    await hold!.done();
    await vi.waitFor(() => expect($('#kept-note').hidden).toBe(false));
    expect(status(root)).toBe(NAME_FIRST);
    expect(asked.map((x) => x.text)).toEqual([RESET_CONFIRM]);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
  });

  it('R2.3-1: the question waits for the display name of a first save; text changed while the save runs gets the line, not the question', async () => {
    // A first save: the display name is asked for, and the kept text waits until the save has answered.
    const one = await asideThenSave({ answer: () => true, displayName: false });
    one.acc.as(A);
    await vi.waitFor(() => expect(one.$('#display-name')).not.toBeNull());
    expect(one.asked).toEqual([]);
    one.$<HTMLInputElement>('#display-name').value = 'Ann';
    one.$('#save-display-name').closest('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(one.asked).toHaveLength(1));
    expect(one.asked[0]).toEqual({ text: SAVED_ASIDE_CONFIRM, status: 'Saved New bot, version 1.' });
    expect(one.app.editor.value).toBe(HALF);
    document.body.replaceChildren();
    // Typed into while the save was on its way: the save keeps what Save was pressed for, and OK would replace newer
    // text, so nothing is asked and the line offers the kept text.
    const two = await asideThenSave({ answer: () => true, hold: ['saveNewBot'] });
    two.acc.as(A);
    await vi.waitFor(() => expect(two.hold!.asked()).toBe(true));
    type(two.app.editor, 'function onTick() { /* NEW-BOT, more */ }');
    two.hold!.release();
    await two.hold!.done();
    await vi.waitFor(() => expect(two.$('#kept-note').hidden).toBe(false));
    expect(status(two.root)).toBe('Saved New bot, version 1.');
    expect(two.asked).toEqual([]);
    expect(two.app.editor.value).toBe('function onTick() { /* NEW-BOT, more */ }');
    expect(two.storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
  });

  it('R2.3-1: a sign-out before the save answers shows no line; a slot another tab filled with Bob\'s text is not offered to Ann', async () => {
    // She signs out while the save is on its way: the slot now holds the text she pressed Save for (set aside), and
    // the late answer neither asks nor shows the line to the signed-out page.
    const one = await asideThenSave({ answer: () => true, hold: ['saveNewBot'] });
    one.acc.as(A);
    await vi.waitFor(() => expect(one.hold!.asked()).toBe(true));
    one.acc.as(null);
    one.hold!.release();
    await one.hold!.done();
    expect(one.storage.map.get(ASIDE_KEY)).toContain('NEW-BOT');
    expect(one.$('#kept-note').hidden).toBe(true);
    expect(one.asked).toEqual([]);
    document.body.replaceChildren();
    // Tab 2, on the same storage, hears Bob before tab 1 does, and Bob's own text is set aside there. Tab 1's save then
    // answers: the slot is Bob's, so Ann is asked nothing and gets none of it.
    const two = await asideThenSave({ answer: () => true, hold: ['saveNewBot'] });
    two.acc.as(A);
    await vi.waitFor(() => expect(two.hold!.asked()).toBe(true));
    const acc2 = account();
    const tab2 = page({ storage: two.storage, account: acc2.deps });
    acc2.as(B);
    type(tab2.app.editor, 'function onTick() { /* BOB-TEXT */ }');
    acc2.as(null);
    expect(two.storage.map.get(ASIDE_KEY)).toContain('BOB-TEXT');
    two.hold!.release();
    await two.hold!.done();
    await vi.waitFor(() => expect(status(two.root)).toBe('Saved New bot, version 1.'));
    expect(two.asked).toEqual([]);
    expect(two.app.editor.value).toBe(NEW);
    expect(two.root.textContent).not.toContain('BOB-TEXT');
  });

  it('R2.3-1: another person signed in before the save answers is asked nothing, and gets nothing of hers', async () => {
    const { app, $, acc, storage, asked, hold } = await asideThenSave({ answer: () => true, hold: ['saveNewBot'] });
    acc.as(A);
    await vi.waitFor(() => expect(hold!.asked()).toBe(true));
    acc.as(B);
    hold!.release();
    await hold!.done();
    await vi.waitFor(() => expect(storage.map.has(ASIDE_KEY)).toBe(false));
    expect(asked).toEqual([]);
    expect(app.editor.value).toBe(STARTER_BOT);
    expect($('#kept-note').hidden).toBe(true);
    expect(everything(storage)).not.toContain('HALF-DONE');
    expect(everything(storage)).not.toContain('NEW-BOT');
  });

  it('R2.3-2: what was run before the page\'s first report goes when the stored draft is another person\'s', async () => {
    await ann();
    const LOGS = 'function onTick(view, api) { if (view.tick < 2) api.log("ANN-LOG-" + view.tick); }';
    const annDraft = (owner: string | null) => {
      const storage = memStore();
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: LOGS, bot: null, name: 'Logger', owner }));
      return storage;
    };
    // (1) A match run, then the first report is nobody; then Bob signs in.
    let acc = lateAccount();
    let pg = page({ storage: annDraft(A.id), account: acc.deps });
    await pg.app.run();
    expect(pg.$('#bot-console').textContent).toContain('ANN-LOG-0');
    acc.as(null);
    expect(pg.app.editor.value).toBe(STARTER_BOT);
    expect(pg.app.viewer.mode).toBe('empty');
    expect(pg.$('#bot-console').textContent).not.toContain('ANN-LOG');
    expect(pg.$('#result').hidden).toBe(true);
    acc.as(B);
    expect(pg.$('#replay-save').hidden).toBe(true);
    document.body.replaceChildren();
    // (2) The match still running when Bob is reported first.
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const slow: RunMatch = (req) => ({ done: gate.then(() => runRequest(factory, { type: 'run', ...req })), cancel: () => {} });
    acc = lateAccount();
    pg = page({ storage: annDraft(A.id), account: acc.deps, runMatch: slow });
    const running = pg.app.run();
    acc.as(B);
    release();
    await running;
    expect(pg.app.viewer.mode).toBe('empty');
    expect(pg.$('#bot-console').textContent).not.toContain('ANN-LOG');
    expect(pg.$('#replay-save').hidden).toBe(true);
    expect(pg.$<HTMLButtonElement>('#run').disabled).toBe(false);
    document.body.replaceChildren();
    // (3) A load error of her text.
    const broken = memStore();
    broken.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() {}\nvar annPlan = ;', bot: null, name: '', owner: A.id }));
    acc = lateAccount();
    pg = page({ storage: broken, account: acc.deps });
    await pg.app.run();
    expect(pg.$('#editor-error').hidden).toBe(false);
    acc.as(null);
    expect(pg.$('#editor-error').hidden).toBe(true);
    expect(pg.app.editor.hasAttribute('aria-invalid')).toBe(false);
    document.body.replaceChildren();
    // The case to keep: text with no owner, run before the first report, stays for the person who signs in.
    acc = lateAccount();
    pg = page({ storage: annDraft(null), account: acc.deps });
    await pg.app.run();
    acc.as(B);
    expect(pg.app.viewer.mode).toBe('replay');
    expect(pg.$('#bot-console').textContent).toContain('ANN-LOG-0');
    expect(pg.$('#replay-save').hidden).toBe(false);
  });

  it('R2.3-3: the text of a bot deleted in "My bots", by "Delete all my data" or elsewhere is unsaved: kept at sign-out, and asked about', async () => {
    const GONE = 'function onTick() { /* GONE-1 */ }';
    const item = (pg: ReturnType<typeof page>, name: string) => [...pg.root.querySelectorAll<HTMLElement>('.bot-item')].find((li) => li.querySelector('h3')?.textContent === name);
    const openGone = async (pg: ReturnType<typeof page>) => {
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(item(pg, 'Gone')?.querySelector('.open-version')).toBeTruthy());
      click(item(pg, 'Gone')!.querySelector<HTMLElement>('.open-version'));
      await vi.waitFor(() => expect(pg.app.editor.value).toBe(GONE));
    };
    const outAndIn = (acc: ReturnType<typeof account>, storage: { map: Map<string, string> }, app: App) => {
      acc.as(null);
      expect(storage.map.get(ASIDE_KEY)).toContain('GONE-1');
      acc.as(A);
      expect(app.editor.value).toBe(GONE);
    };
    // Deleted in "My bots": the editor keeps the text as a new bot, and it is set aside and comes back.
    await ann({ bots: [['Gone', GONE], ['Other', 'function onTick() { /* OTHER */ }']] });
    let storage = memStore();
    let acc = account();
    const asked: string[] = [];
    let pg = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), true) });
    acc.as(A);
    await openGone(pg);
    pg.go('#/my-bots');
    await vi.waitFor(() => expect(pg.root.querySelectorAll('.bot-item')).toHaveLength(2));
    click(item(pg, 'Gone')!.querySelector<HTMLElement>('.delete-bot'));
    await vi.waitFor(() => expect(pg.root.querySelectorAll('.bot-item')).toHaveLength(1));
    expect(pg.$('#editing-note').textContent).toBe('A new bot: Save names it and keeps version 1.');
    // Another form: "Open in editor" on the other bot now asks before it replaces the text.
    asked.length = 0;
    click(pg.$('.open-version'));
    await vi.waitFor(() => expect(asked).toEqual([OPEN_CONFIRM]));
    document.body.replaceChildren();
    // The same through "This bot is no longer in your account" (deleted elsewhere), unchanged text.
    const [g2] = await ann({ bots: [['Gone', GONE]] });
    storage = memStore();
    acc = account();
    pg = page({ storage, account: acc.deps });
    acc.as(A);
    await openGone(pg);
    pg.go('#/');
    await rest.db.query(`delete from ${SCHEMA}.bots where id = $1`, [g2.id]);
    click(pg.$('#save'));
    await vi.waitFor(() => expect(status(pg.root)).toBe(BOT_GONE));
    outAndIn(acc, storage, pg.app);
    document.body.replaceChildren();
    // And through "Delete all my data".
    await ann({ bots: [['Gone', GONE]] });
    storage = memStore();
    acc = account();
    pg = page({ storage, account: acc.deps });
    acc.as(A);
    await openGone(pg);
    pg.go('#/my-bots');
    await vi.waitFor(() => expect(pg.$('.bot-item')).not.toBeNull());
    click(pg.$('#delete-all-data'));
    await vi.waitFor(() => expect(pg.$('#data-status').textContent).toMatch(/is deleted/));
    outAndIn(acc, storage, pg.app);
    document.body.replaceChildren();
    // The nearest case: deleting another bot leaves the open, unchanged version saved, so nothing is kept.
    await ann({ bots: [['Gone', GONE], ['Other', 'function onTick() { /* OTHER */ }']] });
    storage = memStore();
    acc = account();
    pg = page({ storage, account: acc.deps });
    acc.as(A);
    await openGone(pg);
    pg.go('#/my-bots');
    await vi.waitFor(() => expect(pg.root.querySelectorAll('.bot-item')).toHaveLength(2));
    click(item(pg, 'Other')!.querySelector<HTMLElement>('.delete-bot'));
    await vi.waitFor(() => expect(pg.root.querySelectorAll('.bot-item')).toHaveLength(1));
    acc.as(null);
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
  });

  it('R2.3-4: with two tabs, the newer text set aside is kept, whichever tab hears the sign-out first', async () => {
    await ann();
    for (const first of [1, 2]) {
      const storage = memStore();
      const acc1 = account();
      const acc2 = account();
      const t1 = page({ storage, account: acc1.deps });
      acc1.as(A);
      type(t1.app.editor, 'function onTick() { /* EARLY */ }');
      const t2 = page({ storage, account: acc2.deps });
      acc2.as(A);
      expect(t2.app.editor.value).toBe('function onTick() { /* EARLY */ }');
      type(t1.app.editor, 'function onTick() { /* EARLY and LATE */ }');
      if (first === 1) {
        acc1.as(null);
        acc2.as(null);
      } else {
        acc2.as(null);
        acc1.as(null);
      }
      expect(storage.map.get(ASIDE_KEY), `tab ${first} first`).toContain('LATE');
      expect([t1.app.editor.value, t2.app.editor.value]).toEqual([STARTER_BOT, STARTER_BOT]);
      acc1.as(A);
      acc2.as(A);
      expect(t1.app.editor.value).toBe('function onTick() { /* EARLY and LATE */ }');
      expect(storage.map.get(DRAFT_KEY)).toContain('LATE');
      document.body.replaceChildren();
    }
  });

  it('R2.3-7 (3): the adoption is stored, a save after a name change keeps the new name, and a restored text keeps its hash', async () => {
    const [x] = await ann({ bots: [['Xbot', 'function onTick() { /* X1 */ }']] });
    // Text typed signed out and adopted at sign-in is hers after a reload too: Bob, reported first, does not get it.
    const storage = memStore();
    let acc = account();
    let pg = page({ storage, account: acc.deps });
    type(pg.app.editor, 'function onTick() { /* ADOPTED */ }');
    acc.as(A);
    expect(JSON.parse(storage.map.get(DRAFT_KEY)!).owner).toBe(A.id);
    document.body.replaceChildren();
    pg = page({ storage, account: account(B).deps });
    expect(pg.app.editor.value).toBe(STARTER_BOT);
    expect(everything(storage)).not.toContain('ADOPTED');
    document.body.replaceChildren();
    // A new bot's save answered after its name was changed: the editor stays a new bot, under the new name.
    acc = account();
    const hold = holdingAll(acc, ['saveNewBot']);
    pg = page({ account: acc.deps });
    acc.as(A);
    type(pg.$<HTMLInputElement>('#bot-name'), 'Nbot');
    type(pg.app.editor, 'function onTick() { /* N */ }');
    click(pg.$('#save'));
    await vi.waitFor(() => expect(hold.asked()).toBe(true));
    type(pg.$<HTMLInputElement>('#bot-name'), 'Mbot');
    hold.release();
    await hold.done();
    await vi.waitFor(() => expect(status(pg.root)).toBe('Saved Nbot, version 1.'));
    expect(pg.$('#editing-note').textContent).toBe('A new bot: Save names it and keeps version 1.');
    expect(pg.$<HTMLInputElement>('#bot-name').value).toBe('Mbot');
    document.body.replaceChildren();
    // A set-aside edit of Xbot comes back with the hash of the version it was opened from: typed back to that version,
    // the text counts as saved, so a sign-out keeps nothing.
    const asked: string[] = [];
    const s2 = memStore();
    s2.setItem(ASIDE_KEY, JSON.stringify({ source: 'function onTick() { /* X1 edited */ }', bot: x, name: x.name, owner: A.id, loaded: sha256('function onTick() { /* X1 */ }') }));
    acc = account();
    pg = page({ storage: s2, account: acc.deps, confirm: (t) => (asked.push(t), true) });
    acc.as(A);
    expect(pg.app.editor.value).toBe('function onTick() { /* X1 edited */ }');
    type(pg.app.editor, 'function onTick() { /* X1 */ }');
    acc.as(null);
    expect(s2.map.has(ASIDE_KEY)).toBe(false);
    expect(asked).toEqual([]);
  });

  it('R2.3-7 (3): a delete or rename of her open bot, answered after she signed out and in again, still reaches the editor; Bob\'s open bot is left alone', async () => {
    const [x] = await ann({ bots: [['Xbot', 'function onTick() { /* X1 */ }']] });
    const bob = account().deps.storeFor(B.id);
    await bob.setDisplayName('Bob');
    await bob.saveNewBot('Bob bot', 'function onTick() { /* BOB */ }');
    for (const [k, who] of [['renameBot', A], ['deleteBot', A], ['renameBot', B], ['deleteBot', B]] as const) {
      const acc = account();
      const plain = acc.deps.storeFor;
      const hold = holdingAll(acc, [k]);
      const held = acc.deps.storeFor;
      const pg = page({ account: acc.deps });
      acc.as(A);
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      click(pg.$('.open-version'));
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent).toBe('Editing Xbot: Save adds a version.'));
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      if (k === 'renameBot') {
        (pg.$('.bot-item input[type="text"]') as HTMLInputElement).value = 'Xbot two';
        click(pg.$('.rename'));
      } else click(pg.$('.delete-bot'));
      await vi.waitFor(() => expect(hold.asked()).toBe(true));
      acc.deps.storeFor = plain;
      acc.as(null);
      acc.as(who);
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      click(pg.$('.open-version'));
      const mine = who === A ? 'Xbot' : 'Bob bot';
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent).toBe(`Editing ${mine}: Save adds a version.`));
      acc.deps.storeFor = held;
      hold.release();
      await hold.done();
      const want = who === B ? 'Editing Bob bot: Save adds a version.' : k === 'renameBot' ? 'Editing Xbot two: Save adds a version.' : 'A new bot: Save names it and keeps version 1.';
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent, `${k} ${who.email}`).toBe(want));
      await rest.db.query(`delete from ${SCHEMA}.bots where owner_id = $1`, [A.id]);
      const again = await account().deps.storeFor(A.id).saveNewBot('Xbot', 'function onTick() { /* X1 */ }');
      if (!again.ok) throw new Error(again.message);
      x.id = again.value.bot.id;
      document.body.replaceChildren();
    }
  });

  it('R2.3-7 (4): a save answered after another version was opened leaves that version as opened, so it is not kept at sign-out', async () => {
    for (const reopen of [true, false]) {
      await ann({ bots: [['Xbot', 'function onTick() { /* X1 */ }']] });
      const storage = memStore();
      const acc = account();
      const hold = holdingAll(acc, ['saveVersion']);
      const pg = page({ storage, account: acc.deps });
      acc.as(A);
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      click(pg.$('.open-version'));
      await vi.waitFor(() => expect(pg.app.editor.value).toContain('X1'));
      type(pg.app.editor, `function onTick() { /* X-${reopen} */ }`);
      click(pg.$('#save'));
      await vi.waitFor(() => expect(hold.asked()).toBe(true));
      if (reopen) {
        // Version 1 opened again while the save is on its way.
        pg.go('#/my-bots');
        await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
        click(pg.$('.open-version'));
        await vi.waitFor(() => expect(pg.app.editor.value).toBe('function onTick() { /* X1 */ }'));
      }
      hold.release();
      await hold.done();
      await vi.waitFor(() => expect(status(pg.root)).toMatch(/^Saved Xbot, version \d+\.$/));
      // The nearest case is the second: the editor still holds the saved text, which counts as saved.
      acc.as(null);
      expect(storage.map.has(ASIDE_KEY), `reopen ${reopen}`).toBe(false);
      document.body.replaceChildren();
    }
  });

  it('R2.3-7 (5): "Open in editor" and a saved replay\'s "Open" answered after the person left "My bots" open nothing; on "My bots" they open', async () => {
    await ann({ bots: [['Xbot', 'function onTick() { /* X1 */ }']] });
    const saved = await account().deps.storeFor(A.id).saveReplay('Kept', logReplay);
    if (!saved.ok) throw new Error(saved.message);
    for (const leave of [true, false]) {
      for (const what of ['.open-version', '.open-replay']) {
        const asked: string[] = [];
        const acc = account();
        const hold = holdingAll(acc, ['readSource', 'openSavedReplay']);
        const pg = page({ account: acc.deps, confirm: (t) => (asked.push(t), true) });
        acc.as(A);
        type(pg.app.editor, 'function onTick() { /* TYPED */ }');
        pg.go('#/my-bots');
        await vi.waitFor(() => expect(pg.$('.open-replay')).not.toBeNull());
        click(pg.$(what));
        await vi.waitFor(() => expect(hold.asked()).toBe(true));
        if (leave) {
          // Home, and a match of her own drawn there.
          pg.go('#/');
          await pg.app.run();
        }
        hold.release();
        await hold.done();
        const label = `${what}, ${leave ? 'left' : 'stayed'}`;
        if (leave) {
          expect(asked, label).toEqual([]);
          expect(pg.app.editor.value, label).toBe('function onTick() { /* TYPED */ }');
          expect(pg.app.viewer.mode, label).toBe('replay');
          expect(pg.$('#bot-console').textContent, label).not.toContain('seen');
        } else if (what === '.open-version') {
          await vi.waitFor(() => expect(pg.app.editor.value, label).toBe('function onTick() { /* X1 */ }'));
          expect(asked, label).toEqual([OPEN_CONFIRM]);
        } else await vi.waitFor(() => expect(pg.$('#bot-console').textContent, label).toContain('seen'));
        document.body.replaceChildren();
      }
    }
  });
});

describe('the fix after the diff check: R2.F1-1 to R2.F1-5, and the third fix: R2.F2-1, R2.F2-2 and Manager\'s two tabs', () => {
  const HALF = 'function onTick() { /* HALF-DONE */ }';
  const NEW = 'function onTick() { /* NEW-BOT */ }';
  const newBotRows = async () => (await rest.db.query(`select source from ${SCHEMA}.bot_versions where source like '%NEW-BOT%'`)).rows;
  const newBots = async () => (await rest.db.query(`select id from ${SCHEMA}.bots where name = 'New bot'`)).rows;
  /**
   * One browser's storage as two tabs see it: a tab's write reaches the other tab's view a moment later, as
   * localStorage does between tabs (the race of R2.F1-3, and of R2.F2-1's measurements in Chromium).
   */
  function twoViews() {
    const views = [new Map<string, string>(), new Map<string, string>()];
    const pending: (() => void)[] = [];
    const later = (f: () => void) => {
      pending.push(f);
      setTimeout(() => pending.splice(pending.indexOf(f), 1).forEach((g) => g()), 5);
    };
    const view = (i: number): KeyStore & { map: Map<string, string> } => ({
      map: views[i],
      getItem: (k) => views[i].get(k) ?? null,
      setItem: (k, v) => {
        views[i].set(k, v);
        later(() => views[1 - i].set(k, v));
      },
      removeItem: (k) => {
        views[i].delete(k);
        later(() => views[1 - i].delete(k));
      },
    });
    /** Delivers every write still on its way. */
    const flush = () => pending.splice(0).forEach((g) => g());
    return { a: view(0), c: view(1), flush };
  }
  async function ann() {
    await fresh();
    await rest.addUser(A.id);
    await account().deps.storeFor(A.id).setDisplayName('Ann');
  }
  /** Tab A: Ann's half-done bot, set aside at a sign-out; then, signed out, a new bot and Save (R2.3-1's steps). */
  function tabA(storage: KeyStore & { map: Map<string, string> }, o: { confirm: (t: string) => boolean; visible: () => boolean }) {
    const acc = account();
    const asked: string[] = [];
    const pg = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), o.confirm(t)), visible: o.visible });
    acc.as(A);
    type(pg.$<HTMLInputElement>('#bot-name'), 'Half done');
    type(pg.app.editor, HALF);
    acc.as(null);
    type(pg.$<HTMLInputElement>('#bot-name'), 'New bot');
    type(pg.app.editor, NEW);
    click(pg.$('#save'));
    return { ...pg, acc, asked };
  }
  const kept = (storage: { map: Map<string, string> }, ...editors: HTMLTextAreaElement[]) => [...editors.map((e) => e.value), ...storage.map.values()].join('\n').includes('HALF-DONE');

  it('R2.F1-1: the email link opens a second tab: the kept text is not deleted unasked, in both orders of hearing (Reviewer\'s test)', async () => {
    for (const first of ['new tab', 'tab behind'] as const) {
      await ann();
      const storage = memStore();
      // Chromium answers false at once to confirm() in a tab that is not in front; this tab still reports visible
      // (the active tab of a second window), so only "no answer deletes" protects it.
      const a = tabA(storage, { confirm: () => false, visible: () => true });
      const accC = account();
      const askedC: string[] = [];
      const c = page({ storage, account: accC.deps, confirm: (t) => (askedC.push(t), true) });
      if (first === 'new tab') {
        accC.as(A);
        a.acc.as(A);
      } else {
        a.acc.as(A);
        accC.as(A);
      }
      await vi.waitFor(async () => expect(await newBotRows()).not.toHaveLength(0));
      await vi.waitFor(() => expect(status(c.root) + status(a.root)).toContain('Saved New bot, version 1.'));
      await vi.waitFor(() => expect(askedC.length > 0 || kept(storage, a.app.editor, c.app.editor), first).toBe(true));
      expect(kept(storage, a.app.editor, c.app.editor), first).toBe(true);
      document.body.replaceChildren();
    }
  });

  it('R2.F1-1: a tab that is not visible asks nothing and shows the line; the tab in front asks the one question', async () => {
    await ann();
    const storage = memStore();
    const a = tabA(storage, { confirm: () => false, visible: () => false });
    const accC = account();
    const askedC: string[] = [];
    const c = page({ storage, account: accC.deps, confirm: (t) => (askedC.push(t), true) });
    a.acc.as(A);
    accC.as(A);
    // The tab behind took the save (no locks here); the tab in front asks its one question, which OK answers.
    await vi.waitFor(() => expect(askedC).toHaveLength(1));
    expect([ASIDE_CONFIRM, SAVED_ASIDE_CONFIRM]).toContain(askedC[0]);
    expect(a.asked).toEqual([]);
    expect(c.app.editor.value).toBe(HALF);
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    await vi.waitFor(async () => expect(await newBotRows()).toHaveLength(1));
    // A line left in the tab behind finds nothing to offer, and goes.
    a.$('#kept-note').hidden = false;
    click(a.$('#put-back'));
    expect(a.$('#kept-note').hidden).toBe(true);
    expect(a.app.editor.value).toBe(NEW);
    // With no save waiting: a hidden tab shows the line and records nothing, so the tab in front still asks.
    document.body.replaceChildren();
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id }));
    const hiddenAsked: string[] = [];
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* OTHER */ }', bot: null, name: '', owner: A.id }));
    const h = page({ storage, account: account(A).deps, confirm: (t) => (hiddenAsked.push(t), false), visible: () => false });
    expect(hiddenAsked).toEqual([]);
    expect(h.$('#kept-note').hidden).toBe(false);
    expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered).toBeUndefined();
    document.body.replaceChildren();
    const frontAsked: string[] = [];
    const h2 = page({ storage, account: account(A).deps, confirm: (t) => (frontAsked.push(t), false) });
    expect(frontAsked).toEqual([ASIDE_CONFIRM]);
    expect(h2.$('#kept-note').hidden).toBe(false);
    expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered).toBe(true);
  });

  it('R2.F1-1: "Delete it" deletes the kept text after its question; Cancel there keeps it; another person\'s slot is not offered', async () => {
    await ann();
    const storage = memStore();
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id, offered: true }));
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: NEW, bot: null, name: 'New bot', owner: A.id }));
    const answers = [false, true];
    const asked: string[] = [];
    const acc = account(A);
    const pg = page({ storage, account: acc.deps, confirm: (t) => (asked.push(t), answers.shift()!) });
    expect(asked).toEqual([]);
    expect(pg.$('#kept-note').hidden).toBe(false);
    click(pg.$('#delete-kept'));
    expect(asked).toEqual([DELETE_KEPT_CONFIRM]);
    expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
    click(pg.$('#delete-kept'));
    expect(storage.map.has(ASIDE_KEY)).toBe(false);
    expect(pg.$('#kept-note').hidden).toBe(true);
    expect(pg.app.editor.value).toBe(NEW);
    // R2.F1-5 (2): each guard alone. The line left showing (a stand-in for a lost hide) while the slot holds Bob's
    // text: neither button gives it to Ann, and the line goes.
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: 'function onTick() { /* BOB-KEPT */ }', bot: null, name: 'Bob', owner: B.id }));
    for (const b of ['#put-back', '#delete-kept']) {
      pg.$('#kept-note').hidden = false;
      click(pg.$(b));
      expect(pg.app.editor.value, b).toBe(NEW);
      expect(storage.map.get(ASIDE_KEY), b).toContain('BOB-KEPT');
      expect(pg.$('#kept-note').hidden, b).toBe(true);
    }
    // And the line is hidden at a change of person, whatever the slot holds.
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id }));
    pg.$('#kept-note').hidden = false;
    acc.as(B);
    expect(pg.$('#kept-note').hidden).toBe(true);
  });

  it('R2.F2-1 (Reviewer\'s case): the email link\'s tab in front shows the save, or the display-name form, in both orders of hearing; its next Save adds nothing', async () => {
    for (const named of [true, false]) {
      for (const withKept of [false, true]) {
        for (const first of ['new tab', 'tab behind'] as const) {
          const label = `${named ? 'display name' : 'no display name'}, ${withKept ? 'kept text' : 'no kept text'}, ${first} first`;
          if (named) await ann();
          else {
            await fresh();
            await rest.addUser(A.id);
          }
          // One browser's storage, whose writes reach the other tab a moment late, as in Reviewer's Chromium runs.
          const views = twoViews();
          // Tab A, behind: Chromium reports it hidden and answers false at once to a question there.
          let a: { root: HTMLElement; acc: ReturnType<typeof account> };
          if (withKept) a = tabA(views.a, { confirm: () => false, visible: () => false });
          else {
            const acc = account();
            const pg = page({ storage: views.a, account: acc.deps, confirm: () => false, visible: () => false });
            acc.as(null);
            type(pg.$<HTMLInputElement>('#bot-name'), 'New bot');
            type(pg.app.editor, NEW);
            click(pg.$('#save'));
            a = { ...pg, acc };
          }
          expect(status(a.root), label).toContain(SIGN_IN_TO_SAVE);
          // Tab C, the email's link, opens in front once tab A's writes have reached it.
          views.flush();
          const accC = account();
          const c = page({ storage: views.c, account: accC.deps, confirm: () => true });
          if (first === 'new tab') {
            accC.as(A);
            a.acc.as(A);
          } else {
            a.acc.as(A);
            accC.as(A);
          }
          if (!named) {
            // AC-30's first save: the display-name form opens in the tab in front.
            await vi.waitFor(() => expect(c.$('#display-name'), label).not.toBeNull());
          } else if (withKept) {
            // Saved, then the one question in the tab in front, answered OK: the kept text is back there.
            await vi.waitFor(() => expect(c.app.editor.value, label).toBe(HALF));
            expect(await newBotRows(), label).not.toHaveLength(0);
          } else {
            await vi.waitFor(() => expect(status(c.root), label).toBe('Saved New bot, version 1.'));
            // The tab in front knows its text is saved: its next Save makes no second bot.
            // R2.F3-2 (1): tab A may still be saving (R2.F1-3): the count is read once it has stopped changing.
            const before = await settledCount(async () => (await newBots()).length);
            click(c.$('#save'));
            await vi.waitFor(() => expect(status(c.root), label).toBe(NO_CHANGES));
            expect(await newBots(), label).toHaveLength(before);
          }
          // R2.F1-3, carried to milestone 5: tab A may save the same text once more, as at 1708872. Its save has landed
          // before the next case resets the database (R2.F3-2 (1)).
          expect(await settledCount(async () => (await newBots()).length), label).toBeLessThanOrEqual(2);
          views.flush();
          document.body.replaceChildren();
        }
      }
    }
  });

  it('RM2.R6-1: Save in tab 1, and the sign-in heard first by tab 2 (its top bar): tab 2 does not take the mark for its starter, and tab 1 saves', async () => {
    const twoTabs = async () => (await rest.db.query(`select id from ${SCHEMA}.bots where name = 'Two tabs'`)).rows;
    for (const withKept of [false, true]) {
      const label = withKept ? 'kept text' : 'no kept text';
      await ann();
      const shared = memStore();
      const acc1 = account(A);
      const t1 = page({ storage: shared, account: acc1.deps, confirm: () => true });
      const acc2 = account(A);
      const t2 = page({ storage: shared, account: acc2.deps, confirm: () => true });
      if (withKept) {
        type(t1.$<HTMLInputElement>('#bot-name'), 'Half done');
        type(t1.app.editor, HALF);
      }
      acc1.as(null);
      acc2.as(null);
      type(t1.$<HTMLInputElement>('#bot-name'), 'Two tabs');
      type(t1.app.editor, NEW);
      click(t1.$('#save'));
      expect(status(t1.root), label).toContain(SIGN_IN_TO_SAVE);
      // Tab 2 hears the sign-in first (it was signed in from there), then tab 1.
      acc2.as(A);
      expect(status(t2.root), label).not.toContain(NAME_FIRST);
      expect(pendingSave(shared), label).toBe(true);
      acc1.as(A);
      await vi.waitFor(() => expect(status(t1.root), label).toBe('Saved Two tabs, version 1.'));
      expect(await twoTabs(), label).toHaveLength(1);
      expect(status(t2.root), label).toBe('');
      document.body.replaceChildren();
    }
  });

  it('R6b.1-1: Save in tab 1, one key typed in tab 2 (signed out), then the sign-in, in both orders: tab 1\'s text is saved, and tab 2 saves nothing', async () => {
    const bots = async () => (await rest.db.query<{ name: string }>(`select name from ${SCHEMA}.bots order by name`)).rows.map((r) => r.name);
    for (const order of ['tab1-first', 'tab2-first'] as const) {
      await ann();
      const shared = memStore();
      const acc1 = account(null);
      const t1 = page({ storage: shared, account: acc1.deps, confirm: () => true });
      const acc2 = account(null);
      const t2 = page({ storage: shared, account: acc2.deps, confirm: () => true });
      type(t1.$<HTMLInputElement>('#bot-name'), 'Tab one');
      type(t1.app.editor, 'function onTick() { /* TAB-ONE */ }');
      click(t1.$('#save'));
      expect(status(t1.root), order).toContain(SIGN_IN_TO_SAVE);
      type(t2.$<HTMLInputElement>('#bot-name'), 'Tab two');
      type(t2.app.editor, 'function onTick() { /* TAB-TWO */ }');
      // The mark still names tab 1's text.
      expect(pendingSave(shared, Date.now(), sha256('function onTick() { /* TAB-ONE */ }')), order).toBe(true);
      if (order === 'tab1-first') {
        acc1.as(A);
        acc2.as(A);
      } else {
        acc2.as(A);
        acc1.as(A);
      }
      await vi.waitFor(() => expect(status(t1.root), order).toBe('Saved Tab one, version 1.'));
      expect(status(t2.root), order).toBe('');
      expect(await bots(), order).not.toContain('Tab two');
      expect((await bots()).filter((n) => n === 'Tab one'), order).toHaveLength(1);
      document.body.replaceChildren();
    }
  });

  it('R6b.1-1, with the email link\'s new tab: Save and more typing in tab 1, a key in tab 2, then the link opens tab 3 signed in: only tab 1\'s latest text is saved', async () => {
    const versions = async () => (await rest.db.query<{ name: string; source: string }>(`select b.name, v.source from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.owner_id is not null order by b.name`)).rows;
    await ann();
    const shared = memStore();
    const acc1 = account(null);
    const t1 = page({ storage: shared, account: acc1.deps, confirm: () => true });
    const acc2 = account(null);
    const t2 = page({ storage: shared, account: acc2.deps, confirm: () => true });
    type(t1.$<HTMLInputElement>('#bot-name'), 'Tab one');
    type(t1.app.editor, 'function onTick() { /* FIRST */ }');
    click(t1.$('#save'));
    // Tab 1 pressed Save, so its own later typing moves the mark (RM2.R6-1); tab 2's does not (R6b.1-1).
    type(t1.app.editor, 'function onTick() { /* LATEST */ }');
    type(t2.$<HTMLInputElement>('#bot-name'), 'Tab two');
    type(t2.app.editor, 'function onTick() { /* TAB-TWO */ }');
    expect(pendingSave(shared, Date.now(), sha256('function onTick() { /* LATEST */ }'))).toBe(true);
    // The emailed link opens a new tab, signed in from its start, and the session reaches the other two.
    const acc3 = account(A);
    const t3 = page({ storage: shared, account: acc3.deps, confirm: () => true });
    acc1.as(A);
    acc2.as(A);
    await vi.waitFor(async () => expect(await versions()).toEqual([{ name: 'Tab one', source: 'function onTick() { /* LATEST */ }' }]));
    expect(status(t2.root)).toBe('');
    expect(status(t3.root)).not.toContain('Tab two');
  });

  it('R6b.2-1: Save signed out, the tab reloads, the text changes, then the sign-in: the changed text is saved (and without a change, the first)', async () => {
    const versions = async () => (await rest.db.query<{ source: string }>(`select v.source from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.name = 'Reloaded'`)).rows.map((r) => r.source);
    for (const edit of [true, false]) {
      await ann();
      const shared = memStore();
      const tab = memStore();
      const before = page({ storage: shared, tabStorage: tab, account: account(null).deps });
      type(before.$<HTMLInputElement>('#bot-name'), 'Reloaded');
      type(before.app.editor, 'function onTick() { /* FIRST */ }');
      click(before.$('#save'));
      expect(status(before.root)).toContain(SIGN_IN_TO_SAVE);
      // The reload: the page goes, and a new one starts on the same storage and the same tab's storage, signed out
      // (its first report is nobody, which must not end the press).
      document.body.replaceChildren();
      const acc = account(null);
      const after = page({ storage: shared, tabStorage: tab, account: acc.deps });
      expect(after.app.editor.value).toBe('function onTick() { /* FIRST */ }');
      if (edit) type(after.app.editor, 'function onTick() { /* AFTER-RELOAD */ }');
      acc.as(A);
      await vi.waitFor(() => expect(status(after.root), String(edit)).toBe('Saved Reloaded, version 1.'));
      expect(await versions(), String(edit)).toEqual([edit ? 'function onTick() { /* AFTER-RELOAD */ }' : 'function onTick() { /* FIRST */ }']);
      // The sign-in ended the press.
      expect(tab.map.has(SAVE_PRESS_KEY), String(edit)).toBe(false);
      document.body.replaceChildren();
    }
  });

  it('R6b.2-1: a tab that pressed Save earlier does not move a mark another tab\'s later Save wrote: the last press is saved', async () => {
    const versions = async () => (await rest.db.query<{ name: string; source: string }>(`select b.name, v.source from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.owner_id is not null order by b.name`)).rows;
    await ann();
    const shared = memStore();
    const acc1 = account(null);
    const t1 = page({ storage: shared, tabStorage: memStore(), account: acc1.deps });
    const acc2 = account(null);
    const t2 = page({ storage: shared, tabStorage: memStore(), account: acc2.deps });
    type(t1.$<HTMLInputElement>('#bot-name'), 'Tab one');
    type(t1.app.editor, 'function onTick() { /* TAB-ONE */ }');
    click(t1.$('#save'));
    // The marks carry their times: the second press is a later millisecond.
    const t0 = Date.now();
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(t0));
    type(t2.$<HTMLInputElement>('#bot-name'), 'Tab two');
    type(t2.app.editor, 'function onTick() { /* TAB-TWO */ }');
    click(t2.$('#save'));
    type(t1.app.editor, 'function onTick() { /* TAB-ONE-AGAIN */ }');
    expect(pendingSave(shared, Date.now(), sha256('function onTick() { /* TAB-TWO */ }'))).toBe(true);
    acc1.as(A);
    acc2.as(A);
    await vi.waitFor(() => expect(status(t2.root)).toBe('Saved Tab two, version 1.'));
    expect(await versions()).toEqual([{ name: 'Tab two', source: 'function onTick() { /* TAB-TWO */ }' }]);
  });

  it('R7.1-4 (1): with no tab storage (sessionStorage refused), the press is kept in memory and the edited text is saved at the sign-in', async () => {
    const versions = async () => (await rest.db.query<{ source: string }>(`select v.source from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.name = 'No tab store'`)).rows.map((r) => r.source);
    await ann();
    const acc = account(null);
    const t = page({ storage: memStore(), tabStorage: null, account: acc.deps });
    type(t.$<HTMLInputElement>('#bot-name'), 'No tab store');
    type(t.app.editor, 'function onTick() { /* FIRST */ }');
    click(t.$('#save'));
    type(t.app.editor, 'function onTick() { /* EDITED */ }');
    acc.as(A);
    await vi.waitFor(() => expect(status(t.root)).toBe('Saved No tab store, version 1.'));
    expect(await versions()).toEqual(['function onTick() { /* EDITED */ }']);
  });

  it('R6b.2-1: Reset to starter and New bot end this tab\'s press, as the sign-in does', async () => {
    const versions = async () => (await rest.db.query<{ name: string }>(`select b.name from ${SCHEMA}.bots b where b.owner_id is not null`)).rows;
    await ann();
    const tab = memStore();
    const t = page({ storage: memStore(), tabStorage: tab, account: account(null).deps });
    type(t.$<HTMLInputElement>('#bot-name'), 'Pressed');
    type(t.app.editor, 'function onTick() { /* PRESSED */ }');
    click(t.$('#save'));
    expect(tab.map.has(SAVE_PRESS_KEY)).toBe(true);
    click(t.$('#reset-starter'));
    expect(tab.map.has(SAVE_PRESS_KEY)).toBe(false);
    document.body.replaceChildren();
    // New bot is offered with a bot open: a signed-in save opens one, then the person signs out and presses Save.
    const acc = account(A);
    const tab2 = memStore();
    const u = page({ storage: memStore(), tabStorage: tab2, account: acc.deps });
    type(u.$<HTMLInputElement>('#bot-name'), 'Open one');
    type(u.app.editor, 'function onTick() { /* OPEN */ }');
    click(u.$('#save'));
    await vi.waitFor(() => expect(status(u.root)).toBe('Saved Open one, version 1.'));
    acc.as(null);
    type(u.app.editor, 'function onTick() { /* OPEN 2 */ }');
    click(u.$('#save'));
    expect(tab2.map.has(SAVE_PRESS_KEY)).toBe(true);
    click(u.$('#new-bot'));
    expect(tab2.map.has(SAVE_PRESS_KEY)).toBe(false);
    expect(await versions()).toHaveLength(1);
  });

  it('RM2.R6-1: text changed after Save was pressed signed out is the text saved at the sign-in', async () => {
    await ann();
    const storage = memStore();
    const acc = account(null);
    const t = page({ storage, account: acc.deps });
    type(t.$<HTMLInputElement>('#bot-name'), 'Edited later');
    type(t.app.editor, 'function onTick() { /* FIRST */ }');
    click(t.$('#save'));
    type(t.app.editor, 'function onTick() { /* SECOND */ }');
    expect(pendingSave(storage, Date.now(), sha256('function onTick() { /* SECOND */ }'))).toBe(true);
    expect(pendingSave(storage, Date.now(), sha256('function onTick() { /* FIRST */ }'))).toBe(false);
    acc.as(A);
    await vi.waitFor(() => expect(status(t.root)).toBe('Saved Edited later, version 1.'));
    const rows = (await rest.db.query<{ source: string }>(`select v.source from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.name = 'Edited later'`)).rows;
    expect(rows.map((r) => r.source)).toEqual(['function onTick() { /* SECOND */ }']);
  });

  it('AC-38 (Manager\'s re-check at 09179c1): two tabs at the starter after a sign-out; Save in tab 1 and the emailed code there: tab 1 saves, with or without kept text', async () => {
    const twoTabs = async () => (await rest.db.query(`select id from ${SCHEMA}.bots where name = 'Two tabs'`)).rows;
    for (const withKept of [true, false]) {
      for (const tab2 of ['open before', 'opened after'] as const) {
        for (const lag of [false, true]) {
          const label = `${withKept ? 'kept text' : 'no kept text'}, tab 2 ${tab2}, ${lag ? 'storage lag' : 'no lag'}`;
          await ann();
          const views = lag ? twoViews() : null;
          const shared = memStore();
          const [s1, s2] = views ? [views.a, views.c] : [shared, shared];
          const acc1 = account();
          const asked1: string[] = [];
          const t1 = page({ storage: s1, account: acc1.deps, confirm: (t) => (asked1.push(t), true) });
          acc1.as(A);
          const acc2 = account(tab2 === 'open before' ? A : null);
          let t2: ReturnType<typeof page> | null = null;
          if (tab2 === 'open before') t2 = page({ storage: s2, account: acc2.deps });
          if (withKept) {
            type(t1.$<HTMLInputElement>('#bot-name'), 'Half done');
            type(t1.app.editor, HALF);
          }
          views?.flush();
          // The sign-out: both tabs hear it and show the starter.
          acc1.as(null);
          acc2.as(null);
          views?.flush();
          if (!t2) t2 = page({ storage: s2, account: acc2.deps });
          expect(t1.app.editor.value, label).toBe(STARTER_BOT);
          expect(t2.app.editor.value, label).toBe(STARTER_BOT);
          // In tab 1, a new bot and Save; then the emailed code there, so tab 1 hears the sign-in first.
          type(t1.$<HTMLInputElement>('#bot-name'), 'Two tabs');
          type(t1.app.editor, NEW);
          click(t1.$('#save'));
          expect(status(t1.root), label).toContain(SIGN_IN_TO_SAVE);
          acc1.as(A);
          acc2.as(A);
          await vi.waitFor(() => expect(status(t1.root), label).toBe('Saved Two tabs, version 1.'));
          // Tab 1 holds the bot it saved, or, when the slot's clearing by tab 2 had not reached it, the kept text after
          // its one question, answered OK.
          if (t1.app.editor.value !== NEW) expect(asked1, label).toEqual([SAVED_ASIDE_CONFIRM]);
          expect(await twoTabs(), label).toHaveLength(1);
          expect(await newBotRows(), label).toHaveLength(1);
          // The kept text comes back in tab 2, over its starter (R2.2-6 (2)), or waits in the slot.
          if (withKept) expect(kept(s2, t2.app.editor) || kept(s1, t1.app.editor), label).toBe(true);
          views?.flush();
          document.body.replaceChildren();
        }
      }
    }
  });

  it('R2.F3-1 (milestone 5): a name typed on the starter does not replace a kept text that waits, in one tab and in both two-tab orders; a name over an empty slot is still kept', async () => {
    for (const form of ['one tab', 'tab 1 first', 'tab 2 first'] as const) {
      await ann();
      const saved = await account().deps.storeFor(A.id).saveNewBot('Old', 'function onTick() { /* OLD */ }');
      if (!saved.ok) throw new Error(saved.message);
      const storage = memStore();
      storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id }));
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* OTHER */ }', bot: null, name: '', owner: A.id }));
      const acc1 = account(A);
      // Cancel at the kept text's question: HALF waits, offered (D-57); OK to "Reset to starter".
      const t1 = page({ storage, account: acc1.deps, confirm: (t) => t !== ASIDE_CONFIRM });
      expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered, form).toBe(true);
      const acc2 = form === 'one tab' ? null : account(A);
      const t2 = acc2 ? page({ storage, account: acc2.deps }) : null;
      click(t1.$('#reset-starter'));
      type(t1.$<HTMLInputElement>('#bot-name'), 'x');
      if (t2) {
        t2.go('#/my-bots');
        await vi.waitFor(() => expect(t2.$('.open-version')).not.toBeNull());
        click(t2.$('.open-version'));
        await vi.waitFor(() => expect(t2.app.editor.value).toContain('OLD'));
      }
      if (form === 'tab 2 first') acc2?.as(null);
      acc1.as(null);
      if (form === 'tab 1 first') acc2?.as(null);
      expect(storage.map.get(ASIDE_KEY), form).toContain('Half done');
      document.body.replaceChildren();
    }
    // The nearest case the old code got right: with no kept text waiting, a name typed on the starter is kept.
    await ann();
    const storage = memStore();
    const acc = account(A);
    const one = page({ storage, account: acc.deps });
    type(one.$<HTMLInputElement>('#bot-name'), 'Only a name');
    acc.as(null);
    expect(JSON.parse(storage.map.get(ASIDE_KEY)!).name).toBe('Only a name');
  });

  it('R2.F2-3 (milestone 5): "Not now" waits while a display name is being saved, and works again after the answer', async () => {
    await ann();
    await rest.db.query(`delete from ${SCHEMA}.players where user_id = $1`, [A.id]);
    const acc = account(A);
    let release: () => void = () => {};
    const plain = acc.deps.storeFor;
    acc.deps.storeFor = (id) => {
      const s = plain(id);
      return { ...s, setDisplayName: (h: string) => new Promise((res) => (release = () => void s.setDisplayName(h).then(res))) };
    };
    const { $ } = page({ account: acc.deps });
    type($<HTMLInputElement>('#bot-name'), 'Named later');
    click($('#save'));
    await vi.waitFor(() => expect($('#display-name')).not.toBeNull());
    type($<HTMLInputElement>('#display-name'), 'x');
    $('.display-name-form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(($('#display-name-later') as HTMLButtonElement).disabled).toBe(true);
    release();
    await vi.waitFor(() => expect($('#display-name-error').hidden).toBe(false));
    expect(($('#display-name-later') as HTMLButtonElement).disabled).toBe(false);
    // The refusal here is the rule's, not the lock's, so no "Save without a display name".
    expect($('#display-name-skip').hidden).toBe(true);
  });

  it('R2.F2-2: newer unsaved text in a tab whose text is not the stored draft replaces an older kept text left by Cancel, as the line says (Reviewer\'s test, four forms, both orders)', async () => {
    const T2 = 'function onTick() { /* T2-NEWER */ }';
    for (const did of ['reset', 'open', 'save', 'nothing'] as const) {
      for (const first of [1, 2]) {
        const label = `${did}, tab ${first} first`;
        await ann();
        const saved = await account().deps.storeFor(A.id).saveNewBot('Old', 'function onTick() { /* OLD */ }');
        if (!saved.ok) throw new Error(saved.message);
        const storage = memStore();
        storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id }));
        storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* OTHER */ }', bot: null, name: '', owner: A.id }));
        const acc1 = account(A);
        const acc2 = account(A);
        const t1 = page({ storage, account: acc1.deps, confirm: () => false }); // Cancel: the kept text waits (D-57)
        const t2 = page({ storage, account: acc2.deps });
        expect(t1.$('#kept-note').hidden, label).toBe(false);
        expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered, label).toBe(true);
        type(t1.app.editor, T2);
        if (did === 'reset') click(t2.$('#reset-starter'));
        else if (did === 'open') {
          t2.go('#/my-bots');
          await vi.waitFor(() => expect(t2.$('.open-version')).not.toBeNull());
          click(t2.$('.open-version'));
          await vi.waitFor(() => expect(t2.app.editor.value).toContain('OLD'));
        } else if (did === 'save') {
          type(t2.$<HTMLInputElement>('#bot-name'), 'Saved in two');
          type(t2.app.editor, 'function onTick() { /* T2 SAVED */ }');
          click(t2.$('#save'));
          await vi.waitFor(() => expect(status(t2.root)).toBe('Saved Saved in two, version 1.'));
        }
        if (first === 1) {
          acc1.as(null);
          acc2.as(null);
        } else {
          acc2.as(null);
          acc1.as(null);
        }
        expect(storage.map.get(ASIDE_KEY), label).toContain('T2-NEWER');
        expect(JSON.parse(storage.map.get(ASIDE_KEY)!).offered, label).toBeUndefined();
        // Back again: the newer text comes back over the starter.
        acc1.as(A);
        expect(t1.app.editor.value, label).toBe(T2);
        document.body.replaceChildren();
      }
    }
    // The nearest case the old code got right: one tab, Cancel, then newer text and a sign-out: it replaces the kept text.
    await ann();
    const storage = memStore();
    storage.setItem(ASIDE_KEY, JSON.stringify({ source: HALF, bot: null, name: 'Half done', owner: A.id }));
    storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* OTHER */ }', bot: null, name: '', owner: A.id }));
    const acc = account(A);
    const one = page({ storage, account: acc.deps, confirm: () => false });
    type(one.app.editor, T2);
    acc.as(null);
    expect(storage.map.get(ASIDE_KEY)).toContain('T2-NEWER');
    document.body.replaceChildren();
    // And a slot filled at this same sign-out (not offered yet) still wins over a tab's older text (R2.3-4, R2.F1-2).
    const st2 = memStore();
    const a1 = account(A);
    const a2 = account(A);
    const p1 = page({ storage: st2, account: a1.deps });
    const p2 = page({ storage: st2, account: a2.deps });
    type(p2.app.editor, 'function onTick() { /* OLDER */ }');
    type(p1.app.editor, 'function onTick() { /* NEWEST */ }');
    a1.as(null);
    a2.as(null);
    expect(st2.map.get(ASIDE_KEY)).toContain('NEWEST');
  });

  it('R2.F2-3 (1): at a sign-out, a tab gives way only to newer text of the same person, and a new bot with a name counts as newer', () => {
    const MINE = 'function onTick() { /* A-TAB */ }';
    // (a) The stored draft is another person's unsaved text: this tab's own unsaved text is set aside all the same.
    {
      const storage = memStore();
      const acc = account(A);
      const { app } = page({ storage, account: acc.deps });
      type(app.editor, MINE);
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: 'function onTick() { /* B-TEXT */ }', bot: null, name: '', owner: B.id, loaded: null }));
      acc.as(null);
      expect(JSON.parse(storage.map.get(ASIDE_KEY) ?? 'null')?.source).toBe(MINE);
    }
    document.body.replaceChildren();
    // (b) The stored draft is the same person's starter with a name typed (a new bot about to be saved): newer, so this
    // tab gives way and does not set its older text aside over it.
    {
      const storage = memStore();
      const acc = account(A);
      const { app } = page({ storage, account: acc.deps });
      type(app.editor, MINE);
      storage.setItem(DRAFT_KEY, JSON.stringify({ source: STARTER_BOT, bot: null, name: 'Named', owner: A.id, loaded: sha256(STARTER_BOT) }));
      acc.as(null);
      expect(storage.map.has(ASIDE_KEY)).toBe(false);
      expect(app.editor.value).toBe(STARTER_BOT);
    }
  });

  it('R2.F1-2: a tab\'s unsaved text is set aside when another tab reset, opened a version or saved, in both orders; R2.3-4\'s newer text still wins', async () => {
    for (const did of ['reset', 'open', 'save', 'nothing'] as const) {
      for (const first of [1, 2]) {
        await ann();
        const st = account().deps.storeFor(A.id);
        const saved = await st.saveNewBot('Old', 'function onTick() { /* OLD */ }');
        if (!saved.ok) throw new Error(saved.message);
        const storage = memStore();
        const acc1 = account();
        const acc2 = account();
        const t1 = page({ storage, account: acc1.deps });
        acc1.as(A);
        const t2 = page({ storage, account: acc2.deps });
        acc2.as(A);
        type(t1.app.editor, 'function onTick() { /* T1 */ }');
        if (did === 'reset') click(t2.$('#reset-starter'));
        else if (did === 'open') {
          t2.go('#/my-bots');
          await vi.waitFor(() => expect(t2.$('.open-version')).not.toBeNull());
          click(t2.$('.open-version'));
          await vi.waitFor(() => expect(t2.app.editor.value).toContain('OLD'));
        } else if (did === 'save') {
          type(t2.$<HTMLInputElement>('#bot-name'), 'Saved in two');
          type(t2.app.editor, 'function onTick() { /* T2 SAVED */ }');
          click(t2.$('#save'));
          await vi.waitFor(() => expect(status(t2.root)).toBe('Saved Saved in two, version 1.'));
        }
        const label = `${did}, tab ${first} first`;
        if (first === 1) {
          acc1.as(null);
          acc2.as(null);
        } else {
          acc2.as(null);
          acc1.as(null);
        }
        expect(storage.map.get(ASIDE_KEY), label).toContain('T1');
        acc1.as(A);
        expect(t1.app.editor.value, label).toBe('function onTick() { /* T1 */ }');
        document.body.replaceChildren();
      }
    }
  });

  it('R2.F1-4 (3): "Not now" on the display-name form ends the save, which says so, and the line offers the kept text', async () => {
    await fresh();
    await rest.addUser(A.id);
    const storage = memStore();
    const a = tabA(storage, { confirm: () => true, visible: () => true });
    a.acc.as(A);
    await vi.waitFor(() => expect(a.$('#display-name')).not.toBeNull());
    expect(a.$('#kept-note').hidden).toBe(true);
    click(a.$('#display-name-later'));
    await vi.waitFor(() => expect(a.$('#kept-note').hidden).toBe(false));
    expect(status(a.root)).toBe(NAME_LATER);
    expect(a.asked).toEqual([]);
    expect(a.$('#kept-text').textContent).toBe(KEPT_NOTE);
    expect(await newBotRows()).toEqual([]);
    expect(storage.map.get(ASIDE_KEY)).toContain('HALF-DONE');
  });

  it('R2.F1-5 (3): "Delete all my data" answered after the same person signed out and in again reaches the editor; after Bob signed in, not', async () => {
    for (const who of [A, B]) {
      await ann();
      await rest.addUser(B.id);
      const st = account().deps.storeFor(A.id);
      const saved = await st.saveNewBot('Xbot', 'function onTick() { /* X1 */ }');
      if (!saved.ok) throw new Error(saved.message);
      const bob = account().deps.storeFor(B.id);
      await bob.setDisplayName('Bob');
      await bob.saveNewBot('Bob bot', 'function onTick() { /* BOB */ }');
      const acc = account();
      const plain = acc.deps.storeFor;
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => (release = r));
      let call: Promise<unknown> | null = null;
      acc.deps.storeFor = (id) => {
        const s0 = plain(id);
        return { ...s0, deleteMyData: () => (call = gate.then(() => s0.deleteMyData())) as ReturnType<BotStore['deleteMyData']> };
      };
      const pg = page({ account: acc.deps, confirm: () => true });
      acc.as(A);
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      click(pg.$('.open-version'));
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent).toBe('Editing Xbot: Save adds a version.'));
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('#delete-all-data')).not.toBeNull());
      click(pg.$('#delete-all-data'));
      await vi.waitFor(() => expect(call).not.toBeNull());
      acc.deps.storeFor = plain;
      acc.as(null);
      acc.as(who);
      // Each opens their own bot again before the answer comes.
      pg.go('#/my-bots');
      await vi.waitFor(() => expect(pg.$('.open-version')).not.toBeNull());
      click(pg.$('.open-version'));
      const mine = who === A ? 'Xbot' : 'Bob bot';
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent).toBe(`Editing ${mine}: Save adds a version.`));
      release();
      await call;
      const want = who === A ? 'A new bot: Save names it and keeps version 1.' : 'Editing Bob bot: Save adds a version.';
      await vi.waitFor(() => expect(pg.$('#editing-note').textContent, who.email ?? '').toBe(want));
      document.body.replaceChildren();
    }
  });
});

describe('the preview build (no sign-in)', () => {
  it('Save says sign-in is off; there is no My bots link and no Save replay', async () => {
    const { app, $, root } = page();
    click($('#save'));
    expect(status(root)).toBe('Saving needs sign-in, which is off in this preview.');
    expect($('#my-bots-link').hidden).toBe(true);
    app.showReplay(logReplay);
    expect($('#replay-save').hidden).toBe(true);
    expect(resimulate(logReplay).ok).toBe(true);
  });
});
