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
import { BOT_GONE, NAME_FIRST, NO_BOTS, NO_REPLAYS, openEmailPanel, SIGN_IN_TO_SAVE, type Person } from '../src/ui/account.ts';
import { ASIDE_CONFIRM, mountApp, OPEN_CONFIRM, RESET_CONFIRM, type AccountDeps, type App } from '../src/ui/app.ts';
import { LOG_CUT, NOTHING_THIS_TICK } from '../src/ui/console.ts';
import { ASIDE_KEY, DRAFT_KEY, PENDING_SAVE_KEY, PENDING_SAVE_MS, markPendingSave, pendingSave, type KeyStore } from '../src/ui/draft.ts';
import { drawList, type DrawItem } from '../src/ui/draw.ts';
import type { RunMatch } from '../src/ui/runner.ts';
import { STARTER_BOT } from '../src/ui/starter.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { bot, factory, house, replayOf } from './helpers.ts';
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
}
function page(o: PageOpts = {}) {
  const root = document.createElement('div');
  document.body.append(root);
  const location = { hash: '' };
  const app: App = mountApp(root, { runMatch: o.runMatch ?? nodeRunner, readToken: () => '#888888', raf: () => 0, cancelRaf: () => {}, storage: o.storage ?? memStore(), account: o.account, confirm: o.confirm ?? (() => true), download: o.download, location });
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
    acc.deps.storeFor = (id) => {
      const s = plain(id);
      const wait = <K extends keyof BotStore>(k: K) => (async (...a: unknown[]) => {
        called.add(k);
        await gate;
        return (s[k] as (...x: unknown[]) => unknown)(...a);
      }) as BotStore[K];
      return { ...s, readSource: wait('readSource'), saveNewBot: wait('saveNewBot'), openSavedReplay: wait('openSavedReplay') };
    };
    return { release: () => release(), called };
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
    const { release, called } = held(acc);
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
    await new Promise((r) => setTimeout(r, 300));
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
    const { app, $, root } = page({ storage, account: acc.deps });
    type(app.editor, 'function onTick() { /* left behind */ }');
    markPendingSave(storage, true, now - PENDING_SAVE_MS - 1);
    acc.as(A);
    await new Promise((r) => setTimeout(r, 200));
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
  /** A store for everyone whose `k` answers wait for the returned release. */
  function holding<K extends keyof BotStore>(acc: ReturnType<typeof account>, k: K) {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const plain = acc.deps.storeFor;
    let asked = false;
    acc.deps.storeFor = (id) => {
      const st = plain(id);
      return { ...st, [k]: async (...a: unknown[]) => {
        asked = true;
        await gate;
        return (st[k] as (...x: unknown[]) => unknown)(...a);
      } } as BotStore;
    };
    return { release: () => release(), asked: () => asked };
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

  it('R2.2-2: text set aside while nobody was reported is settled when its owner is back over other text: asked, and Cancel deletes it', async () => {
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
      expect(storage.map.has(ASIDE_KEY)).toBe(false);
      if (answer) {
        expect(app.editor.value).toBe('function onTick() { /* D1 */ }');
        expect($('#editing-note').textContent).toBe('Editing Old bot: Save adds a version.');
      } else {
        expect(app.editor.value).toBe('function onTick() { /* X */ }');
        expect([...storage.map.values()].join('\n')).not.toContain('D1');
      }
      // Nothing waits to come back unasked after a reset and a reload.
      click($('#reset-starter'));
      document.body.replaceChildren();
      const again = account();
      const next = page({ storage, account: again.deps });
      again.as(A);
      expect(next.app.editor.value).toBe(STARTER_BOT);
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
    const { release, asked } = holding(acc, 'deleteMyData');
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
    await new Promise((r) => setTimeout(r, 300));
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
    const { app, $, root } = page({ storage, account: acc.deps });
    expect(app.editor.value).toBe(STARTER_BOT);
    click($('#save'));
    expect(pendingSave(storage)).toBe(true);
    acc.as(A);
    expect(app.editor.value).toBe('function onTick() { /* half done */ }');
    await new Promise((r) => setTimeout(r, 300));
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
