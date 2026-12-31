// @vitest-environment jsdom
/**
 * Milestone 5's screens under jsdom, with the real stores (src/lib/ladder.ts, src/lib/store.ts) through supabase-js
 * against migrations 0001 to 0003 on PGlite (test/pglite-rest.ts), each request as the person whose token it
 * carries, so row level security, the grants and the functions decide, as on the live service. The hub's routes
 * are a stub. AC-60 to AC-73, AC-85, AC-93's page side and AC-94, AC-98; and the change of person on the new
 * screens (nothing of A's reaches B's view).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Replay } from '../src/core/replay.ts';
import { API_FUNCTIONS } from '../src/core/api.ts';
import { HOUSE_BOTS } from '../src/core/house/index.ts';
import { BUILDING_TYPES, RULES, UNIT_TYPES } from '../src/core/rules.ts';
import { HUB_UNREACHABLE, hubClient, isTooLargeMark, readReplayAnswer, supabaseLadder, type Hub, type LadderStore, type RoundProgress } from '../src/lib/ladder.ts';
import { LOCKED_TEXT } from '../src/lib/moderation.ts';
import { NAME_RULE, supabaseStore, type BotStore, type StoreClient } from '../src/lib/store.ts';
import type { Person } from '../src/ui/account.ts';
import { SAVE_WITHOUT_NAME } from '../src/ui/account.ts';
import { ALLOW_NEW, NOT_IN_STANDINGS, NOT_SEEN, POLL_TRIES } from '../src/ui/admin.ts';
import { AGENT_FILE_NAME, agentFile } from '../src/ui/agent.ts';
import { mountApp, resultLines, runOn, type AccountDeps, type App } from '../src/ui/app.ts';
import { NO_CLASSES, WRONG_CODE } from '../src/ui/classes.ts';
import { ALREADY_ENTERED, NOTE_NEEDED, REJECTED_HERE } from '../src/ui/entry.ts';
import { COULD_NOT_LOAD_STANDINGS, counted, LOADING_STANDINGS, mountBotPage, NO_ENTRIES, REMOVE_NAME_ADMIN, NO_LONGER_KEPT, NOT_FOUND, SELF_DECLARED, TOO_LARGE, winRate } from '../src/ui/ladder.ts';
import { JOIN_ADMINS, JOIN_TEACHER, PRIVACY_ADMINS, PRIVACY_PARAGRAPHS, PRIVACY_RUNNER, PRIVACY_VISITS } from '../src/ui/privacy.ts';
import type { RunMatch } from '../src/ui/runner.ts';
import { runRequest } from '../src/worker/run-match.ts';
import { factory, house, replayOf } from './helpers.ts';
import { PgRest, SCHEMA, tokenFor } from './pglite-rest.ts';

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy({}, { get: (_t, k) => (k === 'canvas' ? this : () => {}), set: () => true });
  } as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => document.body.replaceChildren());

const uid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const ANN: Person = { id: uid(0xa5), email: 'ann@example.com' };
const BOB: Person = { id: uid(0xb5), email: 'bob@example.com' };
const TEA: Person = { id: uid(0x75), email: 'tea@example.com' };
const ADM: Person = { id: uid(0xad5), email: 'admin@example.com' };
const HUMAN = '00000000-0000-4000-a000-000000000001';
const AGENT = '00000000-0000-4000-a000-000000000002';
const V = { rusher: '00000000-0000-4000-c000-000000000002', turtler: '00000000-0000-4000-c000-000000000003', scout: '00000000-0000-4000-c000-000000000004' };
const BOT_ID = { rusher: '00000000-0000-4000-b000-000000000002' };
const KEY = 'runner-key-for-tests-0123456789abcdef';
const XSS = '<img src=x onerror=alert(1)>';

let rest: PgRest;
let houseReplay: Replay;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;
const clientFor = (who: string | null): StoreClient =>
  createClient('https://auth.example.test', 'anon-key', { db: { schema: SCHEMA }, global: { fetch: rest.fetch() }, ...(who ? { accessToken: async () => tokenFor(who) } : {}) }) as unknown as StoreClient;

beforeAll(async () => {
  rest = await PgRest.start();
  for (const p of [ANN, BOB, TEA, ADM]) await rest.addUser(p.id, p.email ?? undefined);
  await su('insert into platform.admins (user_id) values ($1)', [ADM.id]);
  await su(`insert into ${SCHEMA}.runner_keys (key_sha256) values ($1)`, [createHash('sha256').update(KEY, 'utf8').digest('hex')]);
  houseReplay = await replayOf(house('rusher'), house('turtler'), 'open-field', 1, { keepLogs: false });
}, 60_000);
afterAll(async () => {
  await rest.db.close();
});
beforeEach(async () => {
  await su(`delete from ${SCHEMA}.rounds`);
  await su(`delete from ${SCHEMA}.ladders where kind = 'class'`);
  await su(`delete from ${SCHEMA}.bots where owner_id is not null`);
  for (const t of ['players', 'visits', 'moderation_locks']) await su(`delete from ${SCHEMA}.${t}`);
});

/** The page with the account's callbacks; the ladder store follows the person, as the one client does live. */
function page(
  o: { first?: Person | null; hub?: Hub; confirm?: (t: string) => boolean; download?: (n: string, t: string, type?: string) => void; runMatch?: RunMatch; later?: (f: () => void, ms: number) => void; ladder?: LadderStore | null; real?: boolean; wrapStore?: (s: BotStore) => BotStore } = {},
) {
  let cb: ((p: Person | null) => void) | null = null;
  let who: string | null = o.first?.id ?? null;
  const proxy: StoreClient = { from: (t) => clientFor(who).from(t), rpc: (f, a) => clientFor(who).rpc(f, a) };
  const account: AccountDeps = {
    onPerson: (f) => {
      cb = f;
      f(o.first ?? null);
    },
    storeFor: (id) => (o.wrapStore ?? ((x: BotStore) => x))(supabaseStore(clientFor(id), id)),
    signInWithGoogle: () => {},
    openEmailCode: () => {},
  };
  const root = document.createElement('div');
  document.body.append(root);
  const location = { hash: '' };
  // `real`: the page on jsdom's own address, with its hashchange listener, as on the live site.
  if (o.real) window.location.hash = '';
  const runMatch: RunMatch = o.runMatch ?? ((req) => ({ done: runRequest(factory, { type: 'run', ...req }), cancel: () => {} }));
  const app: App = mountApp(root, {
    runMatch,
    readToken: () => '#888888',
    raf: () => 0,
    cancelRaf: () => {},
    storage: null,
    account,
    confirm: o.confirm ?? (() => true),
    download: o.download,
    location: o.real ? undefined : location,
    visible: () => true,
    ladder: o.ladder === null ? undefined : (o.ladder ?? supabaseLadder(proxy)),
    hub: o.hub,
    later: o.later,
  });
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const $$ = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
  const go = (hash: string) => {
    if (o.real) window.location.hash = hash;
    else {
      location.hash = hash;
      app.route();
    }
  };
  const as = (p: Person | null) => {
    who = p?.id ?? null;
    cb?.(p);
  };
  return { root, app, $, $$, go, as, text: () => root.querySelector('#other-page')?.textContent ?? '' };
}
const click = (e: HTMLElement | null | undefined) => {
  if (!e) throw new Error('no element');
  e.click();
};
const type = (e: HTMLInputElement | HTMLTextAreaElement, v: string) => {
  e.value = v;
  e.dispatchEvent(new Event('input'));
};
/** An admin's "Remove name (admin)" (AC-72): the button, then the yes of the question it asks in the page. */
const removeName = (b: HTMLElement | null | undefined) => {
  click(b);
  click(b?.closest('.mod, #bot-admin')?.querySelector<HTMLElement>('.ask-yes'));
};
const submit = (f: HTMLElement | null) => f?.dispatchEvent(new Event('submit', { cancelable: true }));
const byText = (root: ParentNode, sel: string, text: string) => [...root.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent === text);

// ---- Fixtures in the database, made as the people would make them ------------------------------------------

async function handle(p: Person, h: string) {
  await clientFor(p.id).from('players').insert({ handle: h });
}
async function savedBot(p: Person, name: string, source = `function onTick(view, api) { /* ${name} ${Math.random()} */ }`) {
  const r = await supabaseStore(clientFor(p.id), p.id).saveNewBot(name, source);
  if (!r.ok) throw new Error(r.message);
  return { botId: r.value.bot.id, versionId: r.value.version.id };
}
async function enter(p: Person, ladder: string, version: string, note: string | null = null) {
  const r = await supabaseLadder(clientFor(p.id)).enter(ladder, version, note);
  if (!r.ok) throw new Error(r.message);
  return r.value;
}
/** A round of the hub, recorded through the key functions as the hub records it. */
/** `aFirst` false: the record's `a` played as the replay's player B, as the hub records half of all matches (R5.1-2). */
async function round(ladder: string, matches: { a: string; b: string; map: string; replay: unknown; aFirst?: boolean; winner?: 'a' | 'b' | 'draw' }[]) {
  const r = (await su<{ r: { round_id: string } }>(`select ${SCHEMA}.start_round_with_key($1, $2, $3) as r`, [KEY, ladder, matches.length]))[0].r;
  for (const m of matches) {
    await su(`select ${SCHEMA}.record_match_with_key($1, $2, $3, $4, $5, 1, $8, $9, $6, null, $7)`, [
      KEY,
      r.round_id,
      m.a,
      m.b,
      m.map,
      houseReplay.result.ticks,
      m.replay === null ? null : JSON.stringify(m.replay),
      m.aFirst ?? true,
      m.winner ?? 'a',
    ]);
  }
  await su(`select ${SCHEMA}.finish_round_with_key($1, $2, '[]')`, [KEY, r.round_id]);
  return r.round_id;
}
async function matchId(ladder: string, map: string) {
  return (await su<{ id: string }>(`select id from ${SCHEMA}.matches where ladder_id = $1 and map_id = $2 order by created_at desc limit 1`, [ladder, map]))[0].id;
}

// ---- AC-60: the ladder page ---------------------------------------------------------------------------------

describe('AC-60: the ladder page, signed out', () => {
  it('shows the loading words, then the human standings with the anchors and "No bots have been entered yet."; the agent tab the same', async () => {
    const { $, go, text, $$ } = page();
    go('#/ladder');
    expect(text()).toContain(LOADING_STANDINGS);
    await vi.waitFor(() => expect(text()).toContain(NO_ENTRIES));
    const rows = $$('table.standings tbody tr');
    expect(rows.map((r) => r.querySelector('.bot-link')?.textContent).sort()).toEqual(['Rusher', 'Scout and counter', 'Turtler']);
    for (const r of rows) {
      expect(r.textContent).toContain('House bot');
      expect(r.textContent).toContain('No games yet');
    }
    const head = [...$$('table.standings th')].map((h) => h.textContent);
    expect(head).toEqual(['Rank', 'Display name', 'Bot', 'Rating', 'Wins', 'Draws', 'Losses', 'Win rate (95% interval)', 'Rounds']);
    expect($('#tab-human').getAttribute('aria-selected')).toBe('true');
    go('#/ladder/agent');
    await vi.waitFor(() => expect($$('table.standings th').map((h) => h.textContent)).toContain('Note'));
    expect($('#tab-agent').getAttribute('aria-selected')).toBe('true');
  });

  it('lists entered bots in rating order with rank, handle, bot, rating, wins, draws, losses, the win rate with its interval and rounds', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Ann bot');
    await enter(ANN, HUMAN, a.versionId);
    await su(`update ${SCHEMA}.entries set rating = 1033.4, wins = 7, draws = 1, losses = 2, rounds = 2, status = 'active' where version_id = $1`, [a.versionId]);
    const { go, $$, text } = page();
    go('#/ladder');
    await vi.waitFor(() => expect($$('table.standings tbody tr').length).toBe(4));
    expect(text()).not.toContain(NO_ENTRIES);
    const first = $$('table.standings tbody tr')[0];
    expect([...first.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['1', 'Ann', 'Ann bot v1', '1033', '7', '1', '2', winRate({ wins: 7, draws: 1, losses: 2 }), '2']);
    expect(winRate({ wins: 7, draws: 1, losses: 2 })).toBe('70% (40% to 89%)');
    expect(first.querySelector('a.bot-link')?.getAttribute('href')).toBe(`#/bot/${HUMAN}/${a.botId}`);
  });

  it('on failure says it could not load them and offers Retry, which loads them', async () => {
    const real = supabaseLadder(clientFor(null));
    let fail = true;
    const flaky: LadderStore = { ...real, standings: async (l) => (fail ? { ok: false, message: 'Could not reach Bot Ladder. Check your connection and try again.' } : real.standings(l)) };
    const { go, root, text } = page({ ladder: flaky });
    go('#/ladder');
    await vi.waitFor(() => expect(text()).toContain(COULD_NOT_LOAD_STANDINGS));
    fail = false;
    click(byText(root, 'button', 'Retry'));
    await vi.waitFor(() => expect(text()).toContain('Rusher'));
  });

  it('a build without the database says so rather than loading for ever', () => {
    const { go, text } = page({ ladder: null });
    go('#/ladder');
    expect(text()).toContain('this preview has no database');
  });
});

// ---- AC-63, AC-64, AC-65, AC-70: entering from My bots -------------------------------------------------------

describe('AC-63 to AC-65 and AC-70: entering a version, a newer one, withdrawing, and the agent track', () => {
  it('enters a version as pending; a newer version asks first, withdraws the old entry and starts at 1000; Withdraw takes it out of the standings', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Climber');
    const asked: string[] = [];
    const p = page({ first: ANN, confirm: (t) => (asked.push(t), true) });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$('.entry-box')).not.toBeNull());
    const item = () => p.$('.bot-item');
    const sel = item().querySelector('select.entry-ladder') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Human bots', 'Agent bots (the agent track)']);
    click(item().querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')?.textContent).toContain('Human bots: version 1, pending: it plays in the next round.'));
    expect(asked).toEqual([]);
    // A bot in the human track is not offered the agent ladder (a bot is in one track only).
    expect([...(item().querySelector('select.entry-ladder') as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Human bots']);

    // A newer version.
    await su(`update ${SCHEMA}.entries set status = 'active', rating = 1040 where version_id = $1`, [a.versionId]);
    const v2 = await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(a.botId, 'function onTick(view, api) { /* v2 */ }');
    expect(v2.ok).toBe(true);
    p.go('#/');
    p.go('#/my-bots');
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')?.textContent).toContain('active, rating 1040'));
    click(item().querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')?.textContent).toContain('version 2, pending'));
    expect(asked).toEqual(['Enter version 2 of Climber in Human bots? Your entry of version 1 is withdrawn: it stays in the history and is not scheduled again. Version 2 starts at rating 1000.']);
    expect(await su(`select status, rating::int as rating from ${SCHEMA}.entries where bot_id = $1 order by created_at`, [a.botId])).toEqual([
      { status: 'withdrawn', rating: 1040 },
      { status: 'pending', rating: 1000 },
    ]);
    // Cancel at the question changes nothing.
    asked.length = 0;

    // Withdraw.
    click(item().querySelector<HTMLElement>('.entry-list .withdraw'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')).toBeNull());
    expect(asked[0]).toMatch(/^Withdraw Climber from Human bots\? It stops playing and leaves the standings/);
    const s = page();
    s.go('#/ladder');
    await vi.waitFor(() => expect(s.text()).toContain(NO_ENTRIES));
  });

  it('a version answered No at the question is not entered', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Shy');
    await enter(ANN, HUMAN, a.versionId);
    await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(a.botId, 'function onTick(view, api) { /* shy 2 */ }');
    const p = page({ first: ANN, confirm: () => false });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$('.enter-ladder')).not.toBeNull());
    click(p.$('.enter-ladder'));
    expect(await su(`select count(*)::int as n from ${SCHEMA}.entries where bot_id = $1`, [a.botId])).toEqual([{ n: 1 }]);
  });

  it('shows a rejected entry with its reason (AC-52), and the database\'s limit of 3 entries a ladder in its words', async () => {
    await handle(ANN, 'Ann');
    const bots = [await savedBot(ANN, 'One'), await savedBot(ANN, 'Two'), await savedBot(ANN, 'Three'), await savedBot(ANN, 'Four')];
    for (const b of bots.slice(0, 3)) await enter(ANN, HUMAN, b.versionId);
    await su(`update ${SCHEMA}.entries set status = 'rejected', reject_reason = 'It forfeited every match of a round.' where version_id = $1`, [bots[0].versionId]);
    await enter(ANN, HUMAN, (await savedBot(ANN, 'Five')).versionId);
    const p = page({ first: ANN });
    p.go('#/my-bots');
    // The reason's own full stop is not doubled (Manager's minor (a)).
    await vi.waitFor(() => expect(p.text()).toContain('rejected: It forfeited every match of a round. Enter a new version to play again'));
    expect(p.text()).not.toContain('..');
    const four = [...p.root.querySelectorAll<HTMLElement>('.bot-item')].find((li) => li.querySelector('h3')?.textContent === 'Four')!;
    click(four.querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(four.textContent).toContain('You can have at most 3 entries in a ladder.'));
  });

  it('"Agent bot" needs a note; with one, the entry goes in the agent ladder and the standings show the note as self-declared', async () => {
    await handle(ANN, 'Ann');
    await savedBot(ANN, 'Agent made');
    const p = page({ first: ANN });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$('.entry-box')).not.toBeNull());
    const sel = p.$<HTMLSelectElement>('select.entry-ladder');
    sel.value = AGENT;
    sel.dispatchEvent(new Event('change'));
    expect((p.$('.note-box') as HTMLElement).hidden).toBe(false);
    click(p.$('.enter-ladder'));
    expect(p.$('.note-box .save-error').textContent).toBe(NOTE_NEEDED);
    type(p.$<HTMLTextAreaElement>('textarea.entry-note'), 'n'.repeat(501));
    click(p.$('.enter-ladder'));
    expect(p.$('.note-box .save-error').hidden).toBe(false);
    type(p.$<HTMLTextAreaElement>('textarea.entry-note'), 'Written by a coding agent in one hour from the agent file.');
    click(p.$('.enter-ladder'));
    await vi.waitFor(() => expect(p.$('.entry-list')?.textContent).toContain('Agent bots: version 1, pending'));
    expect([...p.$<HTMLSelectElement>('select.entry-ladder').options].map((o) => o.textContent)).toEqual(['Agent bots (the agent track)']);
    const s = page();
    s.go('#/ladder/agent');
    await vi.waitFor(() => expect(s.$('.note-cell .badge')).not.toBeNull());
    const row = s.$$('table.standings tbody tr').find((r) => r.textContent?.includes('Agent made'))!;
    expect(row.querySelector('.note-cell')?.textContent).toBe(`Written by a coding agent in one hour from the agent file. ${SELF_DECLARED}`);
    s.go('#/ladder');
    await vi.waitFor(() => expect(s.text()).toContain(NO_ENTRIES));
  });
});

// ---- AC-61, AC-62: bot and match pages ------------------------------------------------------------------------

describe('AC-61 and AC-62: a bot\'s matches, a replay, a mark and a removed replay', () => {
  it('a standings row opens the bot\'s matches; each says Watch, "This replay was too large to keep" or "This replay is no longer kept."', async () => {
    await round(HUMAN, [
      { a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay },
      { a: V.rusher, b: V.scout, map: 'corridor', replay: { tooLarge: true, bytes: 250_000 } },
      { a: V.turtler, b: V.rusher, map: 'ore-rush', replay: null },
    ]);
    const p = page();
    p.go('#/ladder');
    await vi.waitFor(() => expect(p.$('a.bot-link')).not.toBeNull());
    p.go(p.$('a.bot-link').getAttribute('href')!);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    expect(p.$('#bot-heading').textContent).toBe('Rusher');
    const rows = p.$$('table.matches tbody tr');
    const cells = (map: string) => [...rows.find((r) => r.textContent?.includes(map))!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells('Open field').slice(0, 4)).toEqual(['Turtler (House bot)', 'Player A', 'Open field', 'Won']);
    expect(cells('Open field')[6]).toBe('Watch');
    expect(cells('Corridor')[6]).toBe(TOO_LARGE);
    expect(cells('Ore rush').slice(1, 4)).toEqual(['Player B', 'Ore rush', 'Lost']);
    expect(cells('Ore rush')[6]).toBe(NO_LONGER_KEPT);
    // The round is named by its time, not by its id (Manager's minor (c)).
    expect(cells('Open field')[4]).toMatch(/^Round of /);
    // The mark is not offered as a replay: only one Watch link.
    expect(p.$$('table.matches a.watch')).toHaveLength(1);
  });

  it('a match opens in the viewer with its replay, signed out; the mark never opens in the viewer; a removed replay says so', async () => {
    await round(HUMAN, [
      { a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay },
      { a: V.rusher, b: V.scout, map: 'corridor', replay: { tooLarge: true, bytes: 250_000 } },
      { a: V.turtler, b: V.rusher, map: 'ore-rush', replay: null },
    ]);
    const p = page();
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'open-field')}`);
    await vi.waitFor(() => expect(p.app.viewer).toBeTruthy());
    await vi.waitFor(() => expect(p.$('#match-viewer canvas')).not.toBeNull());
    expect((p.$('#match-viewer canvas') as HTMLCanvasElement).hidden).toBe(false);
    expect(p.$('#match-line').textContent).toContain(`Player A: Rusher (House bot). Player B: Turtler (House bot). On Open field, seed 1: Rusher won on tick ${houseReplay.result.ticks}.`);
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'corridor')}`);
    await vi.waitFor(() => expect(p.$('#match-replay').textContent).toContain(TOO_LARGE));
    expect(p.$('#match-viewer')).toBeNull();
    expect(p.$('#match-replay canvas')).toBeNull();
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'ore-rush')}`);
    await vi.waitFor(() => expect(p.$('#match-replay').textContent).toBe(NO_LONGER_KEPT));
  });

  it('a withdrawn bot\'s page still lists its past matches (AC-65)', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Retired');
    const e = await enter(ANN, HUMAN, a.versionId);
    await round(HUMAN, [{ a: a.versionId, b: V.rusher, map: 'open-field', replay: houseReplay }]);
    await supabaseLadder(clientFor(ANN.id)).withdraw(e);
    const p = page();
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    expect(p.$('#bot-heading').textContent).toBe('Retired');
    expect(p.text()).toContain('Not in the standings now');
  });

  it('a class ladder\'s match: "Not found" and nothing else for a non-member and a visitor; it plays for a member and for a HintWise admin', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Period 3');
    if (!cls.ok) throw new Error(cls.message);
    await round(cls.value.id, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
    const m = await matchId(cls.value.id, 'open-field');
    for (const who of [null, BOB]) {
      const p = page({ first: who });
      p.go(`#/match/${cls.value.id}/${m}`);
      await vi.waitFor(() => expect(p.$('#not-found')).not.toBeNull());
      expect(p.text()).toBe(NOT_FOUND);
      p.go(`#/bot/${cls.value.id}/${BOT_ID.rusher}`);
      await vi.waitFor(() => expect(p.$('#not-found')).not.toBeNull());
      expect(p.text()).toBe(NOT_FOUND);
    }
    for (const who of [TEA, ADM]) {
      const p = page({ first: who });
      p.go(`#/match/${cls.value.id}/${m}`);
      await vi.waitFor(() => expect(p.$('#match-viewer canvas')).not.toBeNull());
    }
  });

  it('readReplayAnswer and isTooLargeMark read only the hub\'s exact mark as a mark', () => {
    expect(readReplayAnswer(null)).toEqual({ kind: 'gone' });
    expect(readReplayAnswer({ tooLarge: true, bytes: 9 })).toEqual({ kind: 'too-large', bytes: 9 });
    for (const x of [{ tooLarge: true }, { tooLarge: 'yes', bytes: 9 }, { tooLarge: true, bytes: 9, v: 1 }, [1], 'x', { tooLarge: true, bytes: -1 }, { tooLarge: true, bytes: 1.5 }]) expect(isTooLargeMark(x)).toBe(false);
    expect(readReplayAnswer({ v: 1 })).toEqual({ kind: 'replay', replay: { v: 1 } });
  });
});

// ---- AC-66 to AC-69: class ladders -----------------------------------------------------------------------------

describe('AC-66 to AC-69: class ladders', () => {
  it('create gives a join code; a wrong code says so; joining shows the ladder and its note; a student enters a bot there', async () => {
    await handle(TEA, 'Teacher');
    await handle(BOB, 'Bob');
    const t = page({ first: TEA });
    t.go('#/classes');
    await vi.waitFor(() => expect(t.text()).toContain(NO_CLASSES));
    type(t.$<HTMLInputElement>('#class-name'), 'CS 101 period 3');
    submit(t.$('#create-form'));
    await vi.waitFor(() => expect(t.$('#create-status').textContent).toMatch(/^Created\. The join code is [A-HJ-NP-Z2-9]{8}\.$/));
    const code = /([A-Z0-9]{8})\.$/.exec(t.$('#create-status').textContent!)![1];
    await vi.waitFor(() => expect(t.$('.class-list')?.textContent).toContain('CS 101 period 3 (you teach it)'));

    const b = page({ first: BOB });
    b.go('#/classes');
    await vi.waitFor(() => expect(b.$('#join-form')).not.toBeNull());
    expect(b.$('#join-note').textContent).toBe(`${JOIN_TEACHER} ${JOIN_ADMINS} Read the privacy note.`);
    expect(b.$('#join-note a').getAttribute('href')).toBe('#/privacy');
    type(b.$<HTMLInputElement>('#join-code'), 'ZZZZZZZZ');
    submit(b.$('#join-form'));
    await vi.waitFor(() => expect(b.$('#join-error').textContent).toBe(WRONG_CODE));
    type(b.$<HTMLInputElement>('#join-code'), code.toLowerCase());
    submit(b.$('#join-form'));
    await vi.waitFor(() => expect(b.$('#class-heading')?.textContent).toBe('CS 101 period 3'));
    await vi.waitFor(() => expect(b.$$('table.standings tbody tr')).toHaveLength(3));
    // Joining twice changes nothing.
    expect((await supabaseLadder(clientFor(BOB.id)).joinClass(code)).ok).toBe(true);
    expect(await su(`select count(*)::int as n from ${SCHEMA}.ladder_members where user_id = $1`, [BOB.id])).toEqual([{ n: 1 }]);
    // The student enters a bot in the class ladder from My bots.
    await savedBot(BOB, 'Student bot');
    b.go('#/my-bots');
    await vi.waitFor(() => expect(b.$('select.entry-ladder')).not.toBeNull());
    const sel = b.$<HTMLSelectElement>('select.entry-ladder');
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Human bots', 'Agent bots (the agent track)', 'Class: CS 101 period 3']);
    sel.selectedIndex = 2;
    sel.dispatchEvent(new Event('change'));
    click(b.$('.enter-ladder'));
    await vi.waitFor(() => expect(b.$('.entry-list')?.textContent).toContain('CS 101 period 3: version 1, pending'));
  });

  it('the teacher sees every member, reads the sources entered, withdraws an entry, removes a member, rotates the code and deletes the ladder; the bots stay', async () => {
    await handle(TEA, 'Teacher');
    await handle(BOB, 'Bob');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Robotics club');
    if (!cls.ok) throw new Error(cls.message);
    await supabaseLadder(clientFor(BOB.id)).joinClass(cls.value.joinCode);
    const bb = await savedBot(BOB, 'Bob bot');
    await enter(BOB, cls.value.id, bb.versionId);
    const asked: string[] = [];
    const t = page({ first: TEA, confirm: (x) => (asked.push(x), true) });
    t.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(t.$('table.members')).not.toBeNull());
    expect(t.$$('table.members tbody tr').map((r) => [...r.querySelectorAll('td')].slice(0, 2).map((c) => c.textContent))).toEqual([
      ['Teacher', 'teacher'],
      ['Bob', 'student'],
    ]);
    const bobRow = t.$$('table.standings tbody tr').find((r) => r.textContent?.includes('Bob bot'))!;
    expect(bobRow.querySelector('a[href^="#/version/"]')?.getAttribute('href')).toBe(`#/version/${bb.versionId}`);
    // The source through bot_source, as the teacher.
    expect((await supabaseStore(clientFor(TEA.id), TEA.id).readSource(bb.versionId)).ok).toBe(true);
    // Withdraw the entry.
    click(bobRow.querySelector<HTMLElement>('.withdraw-entry'));
    await vi.waitFor(() => expect(t.$$('table.standings tbody tr').some((r) => r.textContent?.includes('Bob bot'))).toBe(false));
    expect(asked.pop()).toMatch(/^Withdraw Bob bot from this ladder\?/);
    // Rotate the code: the old one stops working.
    const old = cls.value.joinCode;
    await vi.waitFor(() => expect(t.$('#rotate-code')).not.toBeNull());
    click(t.$('#rotate-code'));
    await vi.waitFor(() => expect(t.$('#join-code-now').textContent).not.toBe(old));
    expect((await supabaseLadder(clientFor(ANN.id)).joinClass(old)).ok).toBe(false);
    // Remove the member.
    await vi.waitFor(() => expect(t.$('.remove-member')).not.toBeNull());
    click(t.$('.remove-member'));
    await vi.waitFor(() => expect(t.$$('table.members tbody tr')).toHaveLength(1));
    expect(asked.pop()).toBe('Remove Bob from Robotics club? Their entries here are withdrawn.');
    // Delete the ladder.
    click(t.$('#delete-class'));
    await vi.waitFor(() => expect(t.$('#classes-heading')).not.toBeNull());
    expect(asked.pop()).toBe('Delete Robotics club? Its entries, rounds, matches and replays are deleted. The bots stay with their owners.');
    expect(await su(`select count(*)::int as n from ${SCHEMA}.ladders where id = $1`, [cls.value.id])).toEqual([{ n: 0 }]);
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [bb.botId])).toEqual([{ name: 'Bob bot' }]);
  });

  it('a student sees the standings and the join note, not the members; a non-member and a visitor get "Not found"', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Quiet class');
    if (!cls.ok) throw new Error(cls.message);
    await supabaseLadder(clientFor(BOB.id)).joinClass(cls.value.joinCode);
    const s = page({ first: BOB });
    s.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(s.$$('table.standings tbody tr')).toHaveLength(3));
    expect(s.$('#join-note')).not.toBeNull();
    expect(s.$('table.members')).toBeNull();
    for (const who of [ANN, null]) {
      const n = page({ first: who });
      n.go(`#/class/${cls.value.id}`);
      await vi.waitFor(() => expect(n.$('#not-found')).not.toBeNull());
      expect(n.text()).toBe(NOT_FOUND);
    }
  });
});

// ---- AC-71: the file for coding agents --------------------------------------------------------------------------

describe('AC-71: "Give this to your coding agent"', () => {
  it('Download gives one Markdown file with the rules table, every api function, every unit and building, the starter, the replay format and the house bots', () => {
    const got: [string, string, string | undefined][] = [];
    const p = page({ download: (n, t, ty) => got.push([n, t, ty]) });
    p.go('#/agent');
    click(p.$('#agent-download'));
    expect(got).toHaveLength(1);
    const [name, text, ty] = got[0];
    expect(name).toBe(AGENT_FILE_NAME);
    expect(ty).toBe('text/markdown');
    expect(text).toBe(agentFile());
    for (const f of API_FUNCTIONS) {
      expect(text).toContain(`\`${f.name}\``);
      expect(text).toContain(f.signature);
    }
    for (const u of [...UNIT_TYPES, ...BUILDING_TYPES]) expect(text).toMatch(new RegExp(`^\\| ${u} \\|`, 'm'));
    expect(text).toContain(`| worker | ${RULES.units.worker.hp} | ${RULES.units.worker.vision} |`);
    for (const b of HOUSE_BOTS) expect(text).toContain(b.name);
    expect(text).toContain('## The starter bot');
    expect(text).toContain('function onTick(view, api)');
    expect(text).toContain('## The replay format');
    expect(text).toContain('`rulesSha256`');
    expect(p.$('#agent-status').textContent).toBe(`Downloaded ${AGENT_FILE_NAME}.`);
  });
});

// ---- AC-72, AC-73: the admin panel and the privacy note ------------------------------------------------------------

function stubHub(): Hub & { asked: string[] } {
  const asked: string[] = [];
  let n = 0;
  return {
    asked,
    askRound: async (ladderId) => {
      asked.push(ladderId);
      return { ok: true, value: { id: 'hub-1', roundId: null, ladderId, status: 'queued', done: 0, total: 0, note: null } };
    },
    progress: async (id) => {
      n++;
      const p: RoundProgress = n === 1 ? { id, roundId: 'r', ladderId: HUMAN, status: 'running', done: 2, total: 6, note: null } : { id, roundId: 'r', ladderId: HUMAN, status: 'done', done: 6, total: 6, note: null };
      return { ok: true, value: p };
    },
    runnerKeyHash: async () => ({ ok: true, value: createHash('sha256').update('the-hubs-own-key-0123456789', 'utf8').digest('hex') }),
  };
}

describe('AC-72: the admin panel', () => {
  it('a non-admin, and a visitor, see "Not found", and admin_users() refuses them', async () => {
    for (const who of [ANN, null]) {
      const p = page({ first: who });
      p.go('#/admin');
      await vi.waitFor(() => expect(p.$('#not-found')).not.toBeNull());
      expect(p.text()).toBe(NOT_FOUND);
      expect(p.$('#admin-link').hidden).toBe(true);
    }
    expect(await supabaseLadder(clientFor(ANN.id)).adminUsers()).toEqual({ ok: false, message: 'Sign in again, then try once more.' });
  });

  it('an admin sees the people who signed in, every ladder with its last round, runs a round with its progress, and authorizes the runner', async () => {
    await handle(ANN, 'Ann');
    await clientFor(ANN.id).rpc('touch_visit');
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Admin sees me');
    if (!cls.ok) throw new Error(cls.message);
    await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
    const hub = stubHub();
    const waits: (() => void)[] = [];
    const p = page({ first: ADM, hub, later: (f) => void waits.push(f) });
    await vi.waitFor(() => expect(p.$('#admin-link').hidden).toBe(false));
    p.go('#/admin');
    await vi.waitFor(() => expect(p.$('table.people')).not.toBeNull());
    const people = p.$$('table.people tbody tr').map((r) => [...r.querySelectorAll('td')].map((c) => c.textContent));
    expect(people.find((r) => r[0] === 'ann@example.com')?.slice(1, 2)).toEqual(['Ann']);
    expect(people.some((r) => r[0] === 'admin@example.com')).toBe(true);
    await vi.waitFor(() => expect(p.$$('.admin-ladder')).toHaveLength(3));
    expect(p.$$('.admin-ladder h4').map((h) => h.textContent)).toEqual(['Human bots', 'Agent bots', 'Admin sees me']);
    const human = p.$$('.admin-ladder')[0];
    expect(human.textContent).toMatch(/Last round: done, 1 of 1 matches/);
    expect(p.$$('.admin-ladder')[2].textContent).toContain('class ladder of Teacher');
    // Run round now, and its progress until it ends.
    click(human.querySelector<HTMLElement>('.run-round'));
    await vi.waitFor(() => expect(human.querySelector('.round-progress')?.textContent).toBe('Round queued: 0 of 0 matches.'));
    expect(hub.asked).toEqual([HUMAN]);
    expect((human.querySelector('.run-round') as HTMLButtonElement).disabled).toBe(true);
    waits.shift()!();
    await vi.waitFor(() => expect(human.querySelector('.round-progress')?.textContent).toBe('Round running: 2 of 6 matches.'));
    waits.shift()!();
    await vi.waitFor(() => expect(p.$$('.admin-ladder')[0].querySelector('.round-progress')?.textContent ?? 'reloaded').toBeTruthy());
    // Authorize the runner: the hub's hash is stored, and any older key revoked.
    click(p.$('#authorize-runner'));
    await vi.waitFor(() => expect(p.$('#runner-status').textContent).toMatch(/^The runner is authorized/));
    const keys = await su<{ key_sha256: string; revoked: boolean }>(`select key_sha256, revoked_at is not null as revoked from ${SCHEMA}.runner_keys order by created_at`);
    expect(keys.at(-1)).toEqual({ key_sha256: createHash('sha256').update('the-hubs-own-key-0123456789', 'utf8').digest('hex'), revoked: false });
    expect(keys.slice(0, -1).every((k) => k.revoked)).toBe(true);
    await su(`update ${SCHEMA}.runner_keys set revoked_at = null where key_sha256 = $1`, [createHash('sha256').update(KEY, 'utf8').digest('hex')]);
  });

  it('the hub\'s refusal is shown in its words, with its Retry-After', async () => {
    const hub = hubClient(async () => 'tok', async () => new Response(JSON.stringify({ error: 'The queue is full (5 ladders wait). Try again later.' }), { status: 503, headers: { 'retry-after': '60' } }));
    expect(await hub.askRound(HUMAN)).toEqual({ ok: false, message: 'The queue is full (5 ladders wait). Try again later. The hub asks to try again in 60 seconds.' });
    const down = hubClient(async () => 'tok', async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await down.runnerKeyHash()).ok).toBe(false);
    expect(await hubClient(async () => null).progress('x')).toEqual({ ok: false, message: 'Sign in again, then try once more.' });
    const seen: [string, RequestInit | undefined][] = [];
    const good = hubClient(async () => 'tok', async (u, init) => {
      seen.push([String(u), init]);
      return new Response(JSON.stringify({ sha256: 'f'.repeat(64) }), { status: 200 });
    });
    expect(await good.runnerKeyHash()).toEqual({ ok: true, value: 'f'.repeat(64) });
    expect(seen[0][0]).toBe('https://backend-hub-wk2e.onrender.com/bot-ladder/api/runner-key-hash');
    expect((seen[0][1]?.headers as Record<string, string>).authorization).toBe('Bearer tok');
    const bad = hubClient(async () => 'tok', async () => new Response('{"sha256":"nope"}', { status: 200 }));
    expect(await bad.runnerKeyHash()).toEqual({ ok: false, message: 'The hub sent no key hash.' });
    const noJson = hubClient(async () => 'tok', async () => new Response('oops', { status: 502 }));
    expect(await noJson.progress('x')).toEqual({ ok: false, message: 'The hub answered 502.' });
  });

  it('moderation: Remove name, Remove name (admin), Remove note and Withdraw entry; beside what was removed, "Allow a new one", after which the owner\'s field takes a new value (AC-93, AC-94)', async () => {
    await handle(ANN, 'RudeWord');
    await clientFor(ANN.id).rpc('touch_visit');
    const a = await savedBot(ANN, 'Rude bot');
    await enter(ANN, AGENT, a.versionId, 'A rude note');
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    await vi.waitFor(() => expect(p.$('table.people')).not.toBeNull());
    const annRow = () => p.$$('table.people tbody tr').find((r) => r.textContent?.includes('ann@example.com'))!;
    click(annRow().querySelector<HTMLElement>('button.hide'));
    await vi.waitFor(() => expect(annRow().querySelector('button.allow-new')?.textContent).toBe(ALLOW_NEW));
    expect(annRow().textContent).toContain('(removed)');
    expect(p.$('#admin-locks').textContent).toContain('The display name of ann@example.com');
    // The agent ladder's entries: rename the bot, remove the note.
    const agentItem = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Agent bots')!;
    click(agentItem().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(agentItem().querySelector('button[data-kind="bot_name"]')).not.toBeNull());
    removeName(agentItem().querySelector<HTMLElement>('button[data-kind="bot_name"]'));
    await vi.waitFor(() => expect(p.$('#admin-locks').textContent).toContain('The bot name now "Renamed bot"'));
    // The opened entries stay open and are read again in place (R5.1-7 (1)): no second "Show the entries".
    await vi.waitFor(() => expect(agentItem().querySelector('button[data-kind="bot_name"]')?.textContent).toBe(ALLOW_NEW));
    expect(agentItem().querySelector<HTMLElement>('.show-entries')!.hidden).toBe(true);
    expect(agentItem().querySelector('button[data-kind="note"]')).not.toBeNull();
    click(agentItem().querySelector<HTMLElement>('button[data-kind="note"]'));
    await vi.waitFor(() => expect(p.$('#admin-locks').textContent).toContain('The agent note of "Renamed bot"'));
    expect(await su(`select name, agent_note from ${SCHEMA}.bots where id = $1`, [a.botId])).toEqual([{ name: 'Renamed bot', agent_note: '' }]);

    // The owner: each field refuses, beside it, in the database's words (AC-94).
    const o = page({ first: ANN });
    o.go('#/my-bots');
    await vi.waitFor(() => expect(o.$('.bot-item')).not.toBeNull());
    const item = o.$('.bot-item');
    type(item.querySelector('input[aria-label^="New name"]') as HTMLInputElement, 'Rude bot');
    click(item.querySelector<HTMLElement>('.rename'));
    await vi.waitFor(() => expect(item.querySelector('.rename-error')?.textContent).toBe(`The name of this bot: ${LOCKED_TEXT}`));
    const nameInput = item.querySelector('input[aria-label^="New name"]') as HTMLInputElement;
    expect(nameInput.getAttribute('aria-describedby')).toBe(item.querySelector('.rename-error')?.id);
    expect(nameInput.disabled).toBe(false);
    // The note, in the entry step.
    await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(a.botId, 'function onTick(view, api) { /* v2 */ }');
    o.go('#/');
    o.go('#/my-bots');
    await vi.waitFor(() => expect(o.$('.entry-box')).not.toBeNull());
    type(o.$<HTMLTextAreaElement>('textarea.entry-note'), 'Another rude note');
    click(o.$('.enter-ladder'));
    await vi.waitFor(() => expect(o.$('.note-box .save-error').textContent).toBe(`Your agent note: ${LOCKED_TEXT}`));
    // The display name, in the Save step: the refusal beside the field, and the save can go on without one.
    o.go('#/');
    type(o.$<HTMLTextAreaElement>('#bot-source'), 'function onTick(view, api) { /* new */ }');
    click(o.$('#new-bot'));
    type(o.$<HTMLInputElement>('#bot-name'), 'Polite bot');
    click(o.$('#save'));
    await vi.waitFor(() => expect(o.$('#display-name')).not.toBeNull());
    type(o.$<HTMLInputElement>('#display-name'), 'RudeWord2');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#display-name-error').textContent).toBe(`Your display name: ${LOCKED_TEXT}`));
    expect(o.$('#display-name-skip').hidden).toBe(false);
    expect(o.$('#display-name-skip').textContent).toBe(SAVE_WITHOUT_NAME);
    click(o.$('#display-name-skip'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved Polite bot, version 1.'));

    // The admin allows a new name; the owner's rename then succeeds at once.
    click(annRow().querySelector<HTMLElement>('button.allow-new'));
    await vi.waitFor(() => expect(annRow().querySelector('button.allow-new')).toBeNull());
    const allowName = [...p.root.querySelectorAll<HTMLElement>('#admin-locks button.allow-new')].find((b) => b.closest('li')?.textContent?.includes('bot name'))!;
    click(allowName);
    await vi.waitFor(() => expect(p.$('#admin-locks').textContent).not.toContain('The bot name now'));
    o.go('#/my-bots');
    await vi.waitFor(() => expect(o.$('.bot-item')).not.toBeNull());
    const renamed = [...o.root.querySelectorAll<HTMLElement>('.bot-item')].find((li) => li.querySelector('h3')?.textContent === 'Renamed bot')!;
    type(renamed.querySelector('input[aria-label^="New name"]') as HTMLInputElement, 'Kind bot');
    click(renamed.querySelector<HTMLElement>('.rename'));
    await vi.waitFor(() => expect(renamed.querySelector('h3')?.textContent).toBe('Kind bot'));
    expect((await supabaseStore(clientFor(ANN.id), ANN.id).setDisplayName('Ann')).ok).toBe(true);
    // Withdraw entry.
    const entryBtn = () => agentItem().querySelector<HTMLElement>('button[data-kind="entry"]');
    await vi.waitFor(() => expect(entryBtn()).not.toBeNull());
    click(entryBtn());
    await vi.waitFor(async () => expect(await su(`select count(*)::int as n from ${SCHEMA}.entries where bot_id = $1 and status in ('pending', 'active')`, [a.botId])).toEqual([{ n: 0 }]));
  });
});

describe('AC-73: the sign-in record and the privacy note', () => {
  it('signing in records first and last seen; the note says so, says what admins can see and that the runner reads entered sources', async () => {
    page({ first: BOB });
    await vi.waitFor(async () => expect(await su(`select count(*)::int as n from ${SCHEMA}.visits where user_id = $1`, [BOB.id])).toEqual([{ n: 1 }]));
    const p = page();
    p.go('#/privacy');
    const note = p.$('#privacy-note').textContent ?? '';
    for (const s of [PRIVACY_VISITS, PRIVACY_ADMINS, PRIVACY_RUNNER]) expect(note).toContain(s);
    expect(PRIVACY_PARAGRAPHS).toContain(PRIVACY_VISITS);
    expect(PRIVACY_VISITS).toMatch(/first and the last time.*at most once an hour.*Apart from HintWise's own cookieless visit counts, no tracking is added\./);
    expect(PRIVACY_ADMINS).toBe(
      "HintWise admins can see every ladder, class ladders too (handles, bot names, results and replays), to remove abusive names. Admins see each player's email address and when they last signed in.",
    );
    expect(PRIVACY_RUNNER).toMatch(/runner reads the source of every bot entered/);
    expect(`${JOIN_TEACHER} ${JOIN_ADMINS}`).toBe('Your teacher can read the code of bots you enter here. HintWise admins can also see this ladder (names, results and replays) to remove abusive names.');
    expect(p.$('#privacy-link').getAttribute('href')).toBe('#/privacy');
  });
});

// ---- AC-85: text is text -----------------------------------------------------------------------------------------

describe('AC-85: every string a person wrote enters the page as text', () => {
  it('a bot name, an agent note, a class ladder name and a saved replay label made of markup show as text and make no element', async () => {
    await handle(TEA, 'Teacher');
    const a = await savedBot(TEA, XSS);
    await enter(TEA, AGENT, a.versionId, XSS);
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass(XSS);
    if (!cls.ok) throw new Error(cls.message);
    await enter(TEA, cls.value.id, a.versionId);
    await round(AGENT, [{ a: a.versionId, b: V.rusher, map: 'open-field', replay: houseReplay }]);
    await clientFor(TEA.id).from('saved_replays').insert({ label: XSS, replay: houseReplay });
    await clientFor(TEA.id).rpc('touch_visit');
    const pages: [Person | null, string, string][] = [
      [null, '#/ladder/agent', 'table.standings'],
      [null, `#/bot/${AGENT}/${a.botId}`, 'table.matches'],
      [null, `#/match/${AGENT}/${await matchId(AGENT, 'open-field')}`, '#match-line a'],
      [TEA, '#/classes', '.class-list'],
      [TEA, `#/class/${cls.value.id}`, 'table.members'],
      [TEA, '#/my-bots', '.replay-list'],
    ];
    for (const [who, hash, ready] of pages) {
      const p = page({ first: who });
      p.go(hash);
      await vi.waitFor(() => expect(p.$(ready)).not.toBeNull());
      expect(p.root.querySelector('img'), hash).toBeNull();
      expect(p.text(), hash).toContain(XSS);
    }
    const adm = page({ first: ADM, hub: stubHub() });
    adm.go('#/admin');
    await vi.waitFor(() => expect(adm.$$('.admin-ladder').length).toBeGreaterThan(2));
    click(adm.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Agent bots')!.querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(adm.text()).toContain(`${XSS} ${SELF_DECLARED}`));
    expect(adm.root.querySelector('img')).toBeNull();
    expect(adm.text()).toContain(XSS);
  });
});

// ---- AC-98: the words of a forfeit by fuel at once ------------------------------------------------------------------

const NESTED = `function mk(f) { return { [Symbol.iterator]: function () { return { next: function () { return { value: 1, done: false }; }, return: function () { f(); for (;;) {} } }; } }; }
function level(n) { if (n === 0) return function () { for (;;) {} }; var inner = level(n - 1); return function () { try { for (var x of mk(inner)) throw 0; } catch (e) {} }; }
var deep = level(150);
function onTick(v, api) { deep(); api.move(1, 1, 1); }`;

describe('AC-98: a call far past its fuel', () => {
  it('the 150-level bot of R1.F1-1 against Idle: the result line and the note say it ran far past its budget on tick N, and never the 100-tick words', async () => {
    const r = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: NESTED, opponent: 'idle' });
    if (r.type !== 'replay') throw new Error(r.type);
    const n = r.replay.result.ticks;
    expect(runOn(r.replay, 0)).toBe(true);
    expect(resultLines(r.replay)).toEqual([`Your bot ran far past its time budget on tick ${n} and forfeits.`, `Your bot ran far past its time budget on tick ${n}. That tick's commands were not used.`]);
    const text = resultLines(r.replay).join(' ');
    expect(text).not.toContain('used its whole time budget on 100 ticks');
    expect(text).not.toContain('at 100 it forfeits');
    // On the page.
    const p = page();
    type(p.$<HTMLTextAreaElement>('#bot-source'), NESTED);
    p.$<HTMLSelectElement>('#opponent').value = 'idle';
    await p.app.run();
    expect(p.$('#result').textContent).toContain(`Your bot ran far past its time budget on tick ${n} and forfeits.`);
  });

  it('a forfeit by the 100-tick rule keeps the words of AC-11; earlier over-budget ticks are said beside a run-on', async () => {
    const r = await runRequest(factory, { type: 'run', mapId: 'open-field', seed: 1, source: 'function onTick(view, api) { for (;;) {} }', opponent: 'idle' });
    if (r.type !== 'replay') throw new Error(r.type);
    expect(runOn(r.replay, 0)).toBe(false);
    expect(resultLines(r.replay)[0]).toBe(`Idle wins: Your bot used its whole time budget on ${RULES.overBudgetForfeitTicks} ticks and forfeits (tick ${r.replay.result.ticks}).`);
    const made = structuredClone(r.replay);
    made.result.overBudget = [3, 0];
    expect(runOn(made, 0)).toBe(true);
    expect(resultLines(made)[1]).toBe(`Your bot ran far past its time budget on tick ${made.result.ticks}. That tick's commands were not used. Before that it used its whole time budget on 2 ticks.`);
    made.result.forfeit = 'b';
    made.result.winner = 'a';
    made.result.overBudget = [0, 1];
    expect(resultLines(made)[0]).toBe(`Idle ran far past its time budget on tick ${made.result.ticks} and forfeits.`);
  });
});

// ---- A change of person on the new screens ------------------------------------------------------------------------

describe('a change of person: nothing of A\'s reaches B\'s view', () => {
  it('A on her class page and her admin panel signs out; B signs in: B gets "Not found" and his own My bots, with none of A\'s entries', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Private class');
    if (!cls.ok) throw new Error(cls.message);
    const tb = await savedBot(TEA, 'Teacher bot');
    await enter(TEA, HUMAN, tb.versionId);
    const p = page({ first: TEA });
    p.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(p.$('table.members')).not.toBeNull());
    p.as(null);
    expect(p.$('#not-found')).not.toBeNull();
    expect(p.text()).not.toContain('Private class');
    p.as(BOB);
    await vi.waitFor(() => expect(p.$('#not-found')).not.toBeNull());
    expect(p.text()).toBe(NOT_FOUND);
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.text()).toContain('No bots yet'));
    expect(p.text()).not.toContain('Teacher bot');
    p.go('#/classes');
    await vi.waitFor(() => expect(p.text()).toContain(NO_CLASSES));

    const adm = page({ first: ADM, hub: stubHub() });
    adm.go('#/admin');
    await vi.waitFor(() => expect(adm.$('table.people')).not.toBeNull());
    adm.as(BOB);
    await vi.waitFor(() => expect(adm.$('#not-found')).not.toBeNull());
    expect(adm.text()).not.toContain('admin@example.com');
    expect(adm.$('#admin-link').hidden).toBe(true);
  });

  it('R6b.1-5 (7), M14: the class page says it is loading from the first moment, while the person\'s classes are read', async () => {
    const real = supabaseLadder(clientFor(null));
    let release = () => {};
    const held: LadderStore = { ...real, myClasses: (id) => new Promise((res) => (release = () => void real.myClasses(id).then(res))) };
    const p = page({ first: ANN, ladder: held });
    p.go('#/class/2b1f0c3e-0000-4000-8000-0000000000aa');
    await vi.waitFor(() => expect(p.$('#standings')).not.toBeNull());
    expect(p.$('#standings p[role="status"]')?.textContent).toBe(LOADING_STANDINGS);
    release();
  });

  it('an answer for A that arrives after B signed in is dropped', async () => {
    const real = supabaseLadder(clientFor(null));
    const releases: (() => void)[] = [];
    const held: LadderStore = {
      ...real,
      standings: (l) =>
        new Promise((res) => {
          releases.push(() => void real.standings(l).then(res));
        }),
    };
    const p = page({ first: ANN, ladder: held });
    p.go('#/ladder');
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    p.as(BOB);
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[0]();
    // A's answer arrives: nothing is drawn from it; B's page still waits for its own.
    await vi.waitFor(async () => expect((await real.standings({ kind: 'public', track: 'human' })).ok).toBe(true));
    await new Promise<void>((r) => setImmediate(r));
    expect(p.$('table.standings')).toBeNull();
    expect(p.text()).toContain(LOADING_STANDINGS);
    releases[1]();
    await vi.waitFor(() => expect(p.$('table.standings')).not.toBeNull());
  });
});

// ---- Code review round 1 (R5.1-1 to R5.1-9) and Manager's points of acceptance/m5.md ----------------------------

/** A ladder store that records its calls and lets a test change one answer. */
function spyLadder(over: Partial<LadderStore> = {}, who: () => string | null = () => null) {
  const calls: { fn: string; args: unknown[] }[] = [];
  const base = (): LadderStore => supabaseLadder({ from: (t) => clientFor(who()).from(t), rpc: (f, a) => clientFor(who()).rpc(f, a) });
  const store = new Proxy({} as LadderStore, {
    get: (_t, k: string) => (...args: unknown[]) => {
      calls.push({ fn: k, args });
      const f = (over as Record<string, (...a: unknown[]) => unknown>)[k] ?? (base() as unknown as Record<string, (...a: unknown[]) => unknown>)[k];
      return f(...args);
    },
  });
  return { store, calls, count: (fn: string) => calls.filter((c) => c.fn === fn).length };
}

describe('code review round 1 of milestone 5', () => {
  it('R5.1-1 (AC-61): a person\'s bot with no display name reads "(no display name)" in a match list and on the match page, never "House bot"', async () => {
    await handle(ANN, 'Ann_1');
    const a = await savedBot(ANN, 'Annbot');
    await enter(ANN, HUMAN, a.versionId);
    await round(HUMAN, [{ a: V.rusher, b: a.versionId, map: 'open-field', replay: houseReplay }]);
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('handle', ANN.id)).ok).toBe(true);
    const p = page();
    p.go(`#/bot/${HUMAN}/${BOT_ID.rusher}`);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    const row = p.$$('table.matches tbody tr').find((r) => r.textContent?.includes('Annbot'))!;
    expect(row.querySelector('td')?.textContent).toBe('Annbot (no display name)');
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'open-field')}`);
    await vi.waitFor(() => expect(p.$('#match-line').textContent).toContain('Player A: Rusher (House bot). Player B: Annbot (no display name).'));
    expect(p.text()).not.toContain('Annbot (House bot)');
  });

  it('R5.1-2: the match page, the bot page and the class page say which bot was player A, for a match played each way round', async () => {
    await handle(ANN, 'Ann');
    await handle(TEA, 'Teacher');
    const a = await savedBot(ANN, 'Annbot');
    await enter(ANN, HUMAN, a.versionId);
    // The record's a is the Rusher both times; on Corridor it played as player B, and Annbot (player A) won.
    await round(HUMAN, [
      { a: V.rusher, b: a.versionId, map: 'open-field', replay: houseReplay, aFirst: true, winner: 'a' },
      { a: V.rusher, b: a.versionId, map: 'corridor', replay: houseReplay, aFirst: false, winner: 'b' },
    ]);
    const p = page();
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'open-field')}`);
    await vi.waitFor(() => expect(p.$('#match-line').textContent).toMatch(/^Player A: Rusher \(House bot\)\. Player B: Annbot \(Ann\)\. On Open field, seed 1: Rusher won/));
    expect(p.$('#match-heading').textContent).toBe('Rusher against Annbot');
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'corridor')}`);
    await vi.waitFor(() => expect(p.$('#match-line').textContent).toMatch(/^Player A: Annbot \(Ann\)\. Player B: Rusher \(House bot\)\. On Corridor, seed 1: Annbot won/));
    expect(p.$('#match-heading').textContent).toBe('Annbot against Rusher');
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    const cells = (map: string) => [...p.$$('table.matches tbody tr').find((r) => r.textContent?.includes(map))!.querySelectorAll('td')].map((c) => c.textContent);
    expect(cells('Open field').slice(0, 4)).toEqual(['Rusher (House bot)', 'Player B', 'Open field', 'Lost']);
    expect(cells('Corridor').slice(0, 4)).toEqual(['Rusher (House bot)', 'Player A', 'Corridor', 'Won']);
    // A class ladder's list: its columns are the replay's sides.
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Sides class');
    if (!cls.ok) throw new Error(cls.message);
    await round(cls.value.id, [{ a: V.rusher, b: V.turtler, map: 'corridor', replay: houseReplay, aFirst: false, winner: 'b' }]);
    const t = page({ first: TEA });
    t.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(t.$('#class-matches table')).not.toBeNull());
    expect([...t.$$('#class-matches th')].map((h) => h.textContent).slice(0, 2)).toEqual(['Player A', 'Player B']);
    expect([...t.$('#class-matches tbody tr').querySelectorAll('td')].map((c) => c.textContent).slice(0, 4)).toEqual(['Turtler', 'Rusher', 'Corridor', 'Turtler won']);
  });

  it('R5.1-3 (AC-72): a withdrawn or rejected bot that played has "Remove name (admin)" in the admin panel, and its new name is what visitors read', async () => {
    await handle(ANN, 'Ann');
    await handle(BOB, 'Bob');
    const a = await savedBot(ANN, 'Rude bot name');
    const b = await savedBot(BOB, 'Rude rejected name');
    const ea = await enter(ANN, HUMAN, a.versionId);
    await enter(BOB, HUMAN, b.versionId);
    await round(HUMAN, [
      { a: V.rusher, b: a.versionId, map: 'open-field', replay: houseReplay },
      { a: V.rusher, b: b.versionId, map: 'corridor', replay: houseReplay },
    ]);
    expect((await supabaseLadder(clientFor(ANN.id)).withdraw(ea)).ok).toBe(true);
    await su(`update ${SCHEMA}.entries set status = 'rejected', reject_reason = 'It forfeited every match of a round.' where version_id = $1`, [b.versionId]);
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelectorAll('.gone-list li')).toHaveLength(2));
    expect(human().querySelector('.admin-gone')?.textContent).toContain(NOT_IN_STANDINGS);
    const goneRow = (id: string) => human().querySelector<HTMLElement>(`.gone-list li[data-bot="${id}"]`)!;
    expect(goneRow(a.botId).textContent).toContain('Rude bot name (Ann)');
    expect(goneRow(b.botId).textContent).toContain('Rude rejected name (Bob)');
    removeName(goneRow(a.botId).querySelector<HTMLElement>('button[data-kind="bot_name"]'));
    await vi.waitFor(() => expect(goneRow(a.botId).querySelector('button[data-kind="bot_name"]')?.textContent).toBe(ALLOW_NEW));
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [a.botId])).toEqual([{ name: 'Renamed bot' }]);
    const v = page();
    v.go(`#/bot/${HUMAN}/${BOT_ID.rusher}`);
    await vi.waitFor(() => expect(v.$('table.matches')).not.toBeNull());
    expect(v.text()).toContain('Renamed bot (Ann)');
    expect(v.text()).not.toContain('Rude bot name');
    // A house bot is never offered, and a bot in the standings is moderated in its row.
    expect(human().querySelector('.gone-list')?.textContent).not.toContain('Rusher');
  });

  it('R5.1-5: a match opened from a bot\'s list is found in that bot\'s matches, also when the ladder\'s newest 500 no longer hold it', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Oldbot');
    await enter(ANN, HUMAN, a.versionId);
    await round(HUMAN, [{ a: a.versionId, b: V.rusher, map: 'open-field', replay: houseReplay }]);
    const m = await matchId(HUMAN, 'open-field');
    // The ladder-wide list as it reads after 500 newer matches of other bots: without this one.
    const spy = spyLadder({ matches: async (ladder: string, bot?: string) => (bot ? supabaseLadder(clientFor(null)).matches(ladder, bot) : { ok: true, value: [] }) });
    const p = page({ ladder: spy.store });
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('table.matches a.watch')).not.toBeNull());
    const href = p.$('table.matches a.watch').getAttribute('href')!;
    expect(href).toBe(`#/match/${HUMAN}/${m}/${a.botId}`);
    p.go(href);
    await vi.waitFor(() => expect(p.$('#match-line').textContent).toContain('Player A: Oldbot (Ann). Player B: Rusher (House bot).'));
    expect(p.$('#match-heading').textContent).toBe('Oldbot against Rusher');
    expect(spy.calls.filter((c) => c.fn === 'matches').at(-1)?.args).toEqual([HUMAN, a.botId]);
    // The address without a bot still opens (the ladder-wide list).
    p.go(`#/match/${HUMAN}/${m}`);
    await vi.waitFor(() => expect(p.$('#match-viewer canvas')).not.toBeNull());
  });

  it('R5.1-7 (1): a moderation click keeps the opened entries and a running round\'s progress line', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Keepbot');
    await enter(ANN, HUMAN, a.versionId);
    const waits: (() => void)[] = [];
    const p = page({ first: ADM, hub: stubHub(), later: (f) => void waits.push(f) });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.run-round'));
    await vi.waitFor(() => expect(human().querySelector('.round-progress')?.textContent).toBe('Round queued: 0 of 0 matches.'));
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector('button[data-kind="bot_name"]')).not.toBeNull());
    const item = human();
    removeName(item.querySelector<HTMLElement>('button[data-kind="bot_name"]'));
    await vi.waitFor(() => expect(p.$('#admin-locks').textContent).toContain('The bot name now "Renamed bot"'));
    await vi.waitFor(() => expect(item.querySelector('button[data-kind="bot_name"]')?.textContent).toBe(ALLOW_NEW));
    // The same list item, its table, its progress line and its disabled button are all still there.
    expect(human()).toBe(item);
    expect(item.querySelector('.round-progress')?.textContent).toBe('Round queued: 0 of 0 matches.');
    expect(item.querySelector<HTMLButtonElement>('.run-round')!.disabled).toBe(true);
    expect(item.querySelector('table.standings')?.textContent).toContain('Renamed bot');
  });

  it('R5.1-7 (2) and (3): a 409 is followed by its round id, and a failed poll is tried again before the panel stops', async () => {
    const running = { id: 'hub-9', roundId: null, ladderId: HUMAN, by: 'scheduler', status: 'running', done: 3, total: 6, note: null };
    let polls: (() => Response)[] = [];
    const fetcher = async (u: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ error: 'A round is running for this ladder.', ...running }), { status: 409 });
      expect(String(u)).toMatch(/\/api\/round\/hub-9$/);
      return polls.shift()!();
    };
    const down = () => {
      throw new TypeError('Failed to fetch');
    };
    const waits: (() => void)[] = [];
    const p = page({ first: ADM, hub: hubClient(async () => 'tok', fetcher as typeof fetch), later: (f) => void waits.push(f) });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    const line = () => human().querySelector('.round-progress')?.textContent;
    polls = [down, down, () => new Response(JSON.stringify({ ...running, status: 'done', done: 6 }), { status: 200 })];
    click(human().querySelector<HTMLElement>('.run-round'));
    await vi.waitFor(() => expect(line()).toBe('A round is running for this ladder. Round running: 3 of 6 matches.'));
    expect(human().querySelector<HTMLButtonElement>('.run-round')!.disabled).toBe(true);
    waits.shift()!();
    await vi.waitFor(() => expect(line()).toBe(`${HUB_UNREACHABLE} Trying again...`));
    waits.shift()!();
    await vi.waitFor(() => expect(waits).toHaveLength(1));
    waits.shift()!();
    await vi.waitFor(() => expect(line()).toBe('Round done: 6 of 6 matches.'));
    await vi.waitFor(() => expect(human().querySelector<HTMLButtonElement>('.run-round')!.disabled).toBe(false));
    // POLL_TRIES failures in a row: the panel says so and stops.
    polls = Array.from({ length: POLL_TRIES }, () => down);
    click(human().querySelector<HTMLElement>('.run-round'));
    for (let i = 0; i < POLL_TRIES; i++) {
      await vi.waitFor(() => expect(waits).toHaveLength(1));
      waits.shift()!();
    }
    await vi.waitFor(() => expect(line()).toMatch(/The panel stopped following this round/));
    expect(waits).toHaveLength(0);
    expect(human().querySelector<HTMLButtonElement>('.run-round')!.disabled).toBe(false);
  });

  it('R5.1-7 (4) and (5): a failed is_admin() is said with Retry, not "Not found"; an answer for the person who left builds nothing', async () => {
    let fail = true;
    const real = supabaseLadder(clientFor(ADM.id));
    const spy = spyLadder({ isAdmin: async () => (fail ? { ok: false, message: 'Bot Ladder could not do that: boom' } : real.isAdmin()) }, () => ADM.id);
    const p = page({ first: ADM, ladder: spy.store });
    p.go('#/admin');
    await vi.waitFor(() => expect(p.text()).toContain('Could not check whether you are a HintWise admin. Bot Ladder could not do that: boom'));
    expect(p.$('#not-found')).toBeNull();
    fail = false;
    click(byText(p.root, '#other-page button', 'Retry'));
    await vi.waitFor(() => expect(p.$('#admin-people')).not.toBeNull());

    // The guard: the admin's answer arrives after another person signed in.
    const releases: (() => void)[] = [];
    const held = spyLadder({ isAdmin: () => new Promise((res) => releases.push(() => void real.isAdmin().then(res))) }, () => ADM.id);
    const q = page({ first: ADM, ladder: held.store });
    q.go('#/admin');
    await vi.waitFor(() => expect(releases.length).toBeGreaterThan(0));
    const mine = releases.length;
    q.as(BOB);
    await vi.waitFor(() => expect(releases.length).toBeGreaterThan(mine));
    releases[mine - 1]();
    await vi.waitFor(async () => expect((await real.isAdmin()).ok).toBe(true));
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(q.$('#admin-people')).toBeNull();
    expect(q.text()).not.toContain('People who signed in');
  });

  it('R5.1-8 (AC-94, Manager\'s minor (b)): after "Save without a display name" a later Save asks again, so a name the admin allowed is taken at once', async () => {
    await handle(ANN, 'RudeWord');
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('handle', ANN.id)).ok).toBe(true);
    const o = page({ first: ANN });
    const saveNew = async (name: string) => {
      o.go('#/');
      type(o.$<HTMLTextAreaElement>('#bot-source'), `function onTick(view, api) { /* ${name} */ }`);
      click(o.$('#new-bot'));
      type(o.$<HTMLInputElement>('#bot-name'), name);
      click(o.$('#save'));
      await vi.waitFor(() => expect(o.$('#display-name')).not.toBeNull());
    };
    await saveNew('First');
    expect(o.$('#display-name-skip').hidden).toBe(true);
    type(o.$<HTMLInputElement>('#display-name'), 'RudeWord2');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#display-name-error').textContent).toBe(`Your display name: ${LOCKED_TEXT}`));
    click(o.$('#display-name-skip'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved First, version 1.'));
    // The next Save asks again, with the way on beside the field from the start.
    await saveNew('Second');
    expect(o.$('#display-name-skip').hidden).toBe(false);
    click(o.$('#display-name-skip'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved Second, version 1.'));
    // The admin allows a new one; the field takes it at once, in the same tab.
    expect((await supabaseLadder(clientFor(ADM.id)).adminUnlock('handle', ANN.id)).ok).toBe(true);
    await saveNew('Third');
    type(o.$<HTMLInputElement>('#display-name'), 'Annie');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved Third, version 1.'));
    expect(await su(`select handle from ${SCHEMA}.players where user_id = $1`, [ANN.id])).toEqual([{ handle: 'Annie' }]);
  });

  it('R5.1-9 (1): on the real address, a page that moves on (Join) mounts its next page once', async () => {
    await handle(TEA, 'Teacher');
    await handle(BOB, 'Bob');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Once class');
    if (!cls.ok) throw new Error(cls.message);
    const spy = spyLadder({}, () => BOB.id);
    const b = page({ first: BOB, ladder: spy.store, real: true });
    try {
      b.go('#/classes');
      await vi.waitFor(() => expect(b.$('#join-form')).not.toBeNull());
      type(b.$<HTMLInputElement>('#join-code'), cls.value.joinCode);
      submit(b.$('#join-form'));
      await vi.waitFor(() => expect(b.$$('#standings table.standings tbody tr')).toHaveLength(3));
      await new Promise<void>((r) => setTimeout(r, 50));
      expect(spy.calls.filter((c) => c.fn === 'standings')).toHaveLength(1);
      expect(window.location.hash).toBe(`#/class/${cls.value.id}`);
    } finally {
      window.location.hash = '';
    }
  });

  it('R5.1-9 (2) and (3): "Entered ..." shows after the list is read again, with the focus; an agent bot\'s newer version starts with its note', async () => {
    await handle(ANN, 'Ann');
    const h = await savedBot(ANN, 'Humanbot');
    const g = await savedBot(ANN, 'Agentbot');
    await enter(ANN, AGENT, g.versionId, 'Made by a coding agent in an hour.');
    await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(g.botId, 'function onTick(view, api) { /* agent v2 */ }');
    const p = page({ first: ANN });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$$('.entry-box')).toHaveLength(2));
    const item = (id: string) => p.$(`.bot-item[data-bot="${id}"]`);
    expect(item(g.botId).querySelector<HTMLTextAreaElement>('textarea.entry-note')!.value).toBe('Made by a coding agent in an hour.');
    expect(item(h.botId).querySelector<HTMLTextAreaElement>('textarea.entry-note')!.value).toBe('');
    click(item(h.botId).querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item(h.botId).querySelector('.entry-list')?.textContent).toContain('Human bots: version 1, pending'));
    const status = item(h.botId).querySelector<HTMLElement>('.entry-box .save-status')!;
    expect(status.textContent).toBe('Entered Humanbot version 1 in Human bots. It is pending until its first round.');
    expect(document.activeElement).toBe(status);
    // The agent bot's version 2, with the note it had.
    click(item(g.botId).querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item(g.botId).querySelector('.entry-list')?.textContent).toContain('Agent bots: version 2, pending'));
    expect(await su(`select agent_note from ${SCHEMA}.bots where id = $1`, [g.botId])).toEqual([{ agent_note: 'Made by a coding agent in an hour.' }]);
  });

  it('R5.1-9 (4): a match page whose replay cannot be read offers no "Run again"', async () => {
    await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: { v: 1, unreadable: true } }]);
    const p = page();
    p.go(`#/match/${HUMAN}/${await matchId(HUMAN, 'open-field')}`);
    await vi.waitFor(() => expect(p.$('#match-viewer')?.textContent).toContain('The replay could not be read.'));
    const again = byText(p.root, '#match-viewer button', 'Run again')!;
    expect(again.hidden).toBe(true);
  });

  it('R5.1-6 and CR-27 (0004): a student\'s page never asks for the join code and the database refuses it; the teacher\'s page reads it through class_join_code', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Code class');
    if (!cls.ok) throw new Error(cls.message);
    expect((await supabaseLadder(clientFor(BOB.id)).joinClass(cls.value.joinCode)).ok).toBe(true);
    const urls: string[] = [];
    const watched = (who: string) =>
      createClient('https://auth.example.test', 'anon-key', {
        db: { schema: SCHEMA },
        global: { fetch: (u: RequestInfo | URL, i?: RequestInit) => (urls.push(decodeURIComponent(String(u))), rest.fetch()(u, i)) },
        accessToken: async () => tokenFor(who),
      }) as unknown as StoreClient;
    const student = await supabaseLadder(watched(BOB.id)).myClasses(BOB.id);
    expect(student).toEqual({ ok: true, value: [{ id: cls.value.id, name: 'Code class', role: 'student', joinCode: null }] });
    expect(urls.filter((u) => u.includes('join_code'))).toEqual([]);
    const direct = await clientFor(BOB.id).from('ladders').select('join_code').eq('id', cls.value.id);
    expect(direct.error?.message).toMatch(/permission denied/);
    urls.length = 0;
    const teacher = await supabaseLadder(watched(TEA.id)).myClasses(TEA.id);
    expect(teacher).toEqual({ ok: true, value: [{ id: cls.value.id, name: 'Code class', role: 'teacher', joinCode: cls.value.joinCode }] });
    expect(urls.some((u) => u.endsWith('/rpc/class_join_code'))).toBe(true);
    const t = page({ first: TEA });
    t.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(t.$('#join-code-now')?.textContent).toBe(cls.value.joinCode));
  });

  it('CR-26 (0004): a person who set a display name through the Data API alone is in the admin\'s people list, with Remove name', async () => {
    await clientFor(BOB.id).from('players').insert({ handle: 'Bob_rude' });
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    await vi.waitFor(() => expect(p.$('table.people')).not.toBeNull());
    const bobRow = () => p.$$('table.people tbody tr').find((r) => r.textContent?.includes('bob@example.com'))!;
    await vi.waitFor(() => expect(bobRow()).toBeTruthy());
    expect([...bobRow().querySelectorAll('td')].map((c) => c.textContent).slice(0, 4)).toEqual(['bob@example.com', 'Bob_rude', NOT_SEEN, NOT_SEEN]);
    click(bobRow().querySelector<HTMLElement>('button.hide'));
    await vi.waitFor(() => expect(bobRow().querySelector('button.allow-new')?.textContent).toBe(ALLOW_NEW));
    expect(await su(`select handle from ${SCHEMA}.players where user_id = $1`, [BOB.id])).toEqual([{ handle: null }]);
  });
});

// ---- Code review round 2 (R5.2-1 to R5.2-4) and Manager's minors (d) and (e) of the re-check at 01c5668 -------

/** A ladder store whose ladder-wide match list answers without any match, as it does once 500 newer ones were played. */
const pastTheLadders500 = (who: () => string | null) =>
  spyLadder({ matches: async (ladder: string, bot?: string) => (bot ? supabaseLadder(clientFor(who())).matches(ladder, bot) : { ok: true as const, value: [] }) }, who);

/** A person's bot that played one round against the Rusher and was then withdrawn. */
async function goneBot(p: Person, name: string, map = 'open-field') {
  const b = await savedBot(p, name);
  const e = await enter(p, HUMAN, b.versionId);
  await round(HUMAN, [{ a: V.rusher, b: b.versionId, map, replay: houseReplay }]);
  expect((await supabaseLadder(clientFor(p.id)).withdraw(e)).ok).toBe(true);
  return b;
}

describe('code review round 2 of milestone 5', () => {
  it('R5.2-1 (AC-72): a withdrawn bot whose matches are older than the ladder\'s newest 500, renamed by its owner, is renamed by the admin from its own page', async () => {
    await handle(ANN, 'Ann_1');
    const a = await goneBot(ANN, 'Mild name');
    expect((await clientFor(ANN.id).from('bots').update({ name: 'Rude bot name' }).eq('id', a.botId)).error).toBeNull();
    const spy = pastTheLadders500(() => ADM.id);
    const asked: string[] = [];
    const p = page({ first: ADM, ladder: spy.store, hub: stubHub(), confirm: (t) => (asked.push(t), true) });
    // The panel's list cannot reach it.
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector('table.standings')).not.toBeNull());
    expect(p.text()).not.toContain('Rude bot name');
    // Its own page does.
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(REMOVE_NAME_ADMIN));
    expect(p.$('#bot-heading').textContent).toBe('Rude bot name');
    click(p.$('#bot-admin-name'));
    // The question is asked in the page, not with the browser's confirm (in-app browsers answer that "no" at once).
    expect(p.$('#bot-admin .ask-question').textContent).toBe('Remove the name "Rude bot name"? It becomes "Renamed bot" and its owner cannot choose another until you allow a new one.');
    click(p.$('#bot-admin .ask-yes'));
    expect(asked).toEqual([]);
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(ALLOW_NEW));
    expect(p.$('#bot-heading').textContent).toBe('Renamed bot');
    expect(document.activeElement).toBe(p.$('#bot-admin-name'));
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [a.botId])).toEqual([{ name: 'Renamed bot' }]);
    expect((await clientFor(ANN.id).from('bots').update({ name: 'Rude again' }).eq('id', a.botId)).error?.message).toBe(LOCKED_TEXT);
    const v = page();
    v.go(`#/bot/${HUMAN}/${BOT_ID.rusher}`);
    await vi.waitFor(() => expect(v.$('table.matches')).not.toBeNull());
    expect(v.text()).toContain('Renamed bot (Ann_1)');
    // "Allow a new one" there too; the owner's rename then goes through.
    click(p.$('#bot-admin-name'));
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(REMOVE_NAME_ADMIN));
    expect((await clientFor(ANN.id).from('bots').update({ name: 'Kind bot' }).eq('id', a.botId)).error).toBeNull();
    // Not for a house bot, not for a person who is not an admin, not signed out.
    p.go(`#/bot/${HUMAN}/${BOT_ID.rusher}`);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(p.$('#bot-admin-name')).toBeNull();
    for (const who of [ANN, null]) {
      const o = page({ first: who });
      o.go(`#/bot/${HUMAN}/${a.botId}`);
      await vi.waitFor(() => expect(o.$('table.matches')).not.toBeNull());
      await new Promise<void>((r) => setTimeout(r, 20));
      expect(o.$('#bot-admin-name')).toBeNull();
    }
  });

  it('Manager\'s minor (e): the bot list\'s side column is headed "Played as"', async () => {
    await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
    const p = page();
    p.go(`#/bot/${HUMAN}/${BOT_ID.rusher}`);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    expect(p.$$('table.matches th').map((h) => h.textContent)).toEqual(['Opponent', 'Played as', 'Map', 'Result', 'Round', 'Date', 'Replay']);
  });

  it('R5.2-2: the hub\'s other 409, a refused request, is not followed; a note\'s own full stop is not doubled', async () => {
    const refused = { id: 'hub-7', roundId: null, ladderId: HUMAN, by: 'admin', status: 'refused', done: 0, total: 0, note: 'A round is running for this ladder.' };
    const polls: string[] = [];
    const fetcher = async (u: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') return new Response(JSON.stringify({ error: refused.note, ...refused }), { status: 409 });
      polls.push(String(u));
      return new Response('{}', { status: 500 });
    };
    const hub = hubClient(async () => 'tok', fetcher as typeof fetch);
    expect(await hub.askRound(HUMAN)).toEqual({ ok: false, message: 'A round is running for this ladder.' });
    const waits: (() => void)[] = [];
    const p = page({ first: ADM, hub, later: (f) => void waits.push(f) });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.run-round'));
    await vi.waitFor(() => expect(human().querySelector('.round-progress')?.textContent).toBe('A round is running for this ladder.'));
    expect(human().querySelector<HTMLButtonElement>('.run-round')!.disabled).toBe(false);
    expect(waits).toHaveLength(0);
    expect(polls).toEqual([]);
    // A round that ends with a note.
    const noted: Hub = { ...stubHub(), askRound: async (ladderId) => ({ ok: true, value: { id: 'hub-8', roundId: 'r', ladderId, status: 'done', done: 3, total: 6, note: 'Stopped: the day\'s budget of matches is spent.' } }) };
    const q = page({ first: ADM, hub: noted });
    q.go('#/admin');
    const qh = () => q.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(qh()).toBeTruthy());
    click(qh().querySelector<HTMLElement>('.run-round'));
    await vi.waitFor(() => expect(qh().querySelector('.round-progress')?.textContent).toBe('Round done: 3 of 6 matches. Stopped: the day\'s budget of matches is spent.'));
  });

  it('R5.2-3 (1): a house bot that played a ladder and is not in its standings is never offered in the list of bots that left', async () => {
    const before = await su<{ id: string; status: string }>(`select id, status from ${SCHEMA}.entries where ladder_id = $1 and version_id = $2`, [HUMAN, V.rusher]);
    try {
      await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
      await su(`update ${SCHEMA}.entries set status = 'withdrawn' where ladder_id = $1 and version_id = $2`, [HUMAN, V.rusher]);
      await handle(BOB, 'Bob');
      await goneBot(BOB, 'Bobgone', 'corridor');
      const p = page({ first: ADM, hub: stubHub() });
      p.go('#/admin');
      const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
      await vi.waitFor(() => expect(human()).toBeTruthy());
      click(human().querySelector<HTMLElement>('.show-entries'));
      await vi.waitFor(() => expect(human().querySelectorAll('.gone-list li')).toHaveLength(1));
      expect(human().querySelector('.gone-list')?.textContent).toContain('Bobgone (Bob)');
      expect(human().querySelector(`.gone-list li[data-bot="${BOT_ID.rusher}"]`)).toBeNull();
    } finally {
      for (const e of before) await su(`update ${SCHEMA}.entries set status = $2 where id = $1`, [e.id, e.status]);
    }
  });

  it('R5.2-3 (4) and (5), Manager\'s minor (d): "(no display name)" once in the list of bots that left; after a click the focus is on that field\'s new button', async () => {
    const b = await goneBot(BOB, 'Bobbot');
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector(`.gone-list li[data-bot="${b.botId}"]`)).not.toBeNull());
    const li = () => human().querySelector<HTMLElement>(`.gone-list li[data-bot="${b.botId}"]`)!;
    expect(li().textContent).toBe('Bobbot (no display name) Remove name (admin)');
    removeName(li().querySelector<HTMLElement>('button[data-kind="bot_name"]'));
    await vi.waitFor(() => expect(li().querySelector('button[data-kind="bot_name"]')?.textContent).toBe(ALLOW_NEW));
    await vi.waitFor(() => expect(document.activeElement).toBe(li().querySelector('button[data-kind="bot_name"]')));
    // An entry withdrawn from the standings has no button left there: the focus goes to its ladder's heading.
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Staying');
    await enter(ANN, HUMAN, a.versionId);
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector(`tr button[data-mod^="entry:"]`)).not.toBeNull());
    click(human().querySelector<HTMLElement>(`tr button[data-mod^="entry:"]`));
    await vi.waitFor(() => expect(document.activeElement).toBe(human().querySelector('h4')));
  });

  it('R5.2-3 (7): when the standings fail, the list of bots that left goes too, and Retry reads both', async () => {
    const b = await goneBot(BOB, 'Retrybot');
    let fail = true;
    const spy = spyLadder({ standings: async (l: Parameters<LadderStore['standings']>[0]) => (fail ? { ok: false as const, message: 'Bot Ladder could not do that: boom' } : supabaseLadder(clientFor(ADM.id)).standings(l)) }, () => ADM.id);
    const p = page({ first: ADM, ladder: spy.store, hub: stubHub() });
    fail = false;
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector(`.gone-list li[data-bot="${b.botId}"]`)).not.toBeNull());
    // A moderation click reads them again, and this time the standings fail.
    fail = true;
    removeName(human().querySelector<HTMLElement>(`.gone-list li[data-bot="${b.botId}"] button`));
    await vi.waitFor(() => expect(human().querySelector('.admin-entries')?.textContent).toContain('boom'));
    expect(human().querySelector('.gone-list')).toBeNull();
    fail = false;
    click(byText(human(), 'button', 'Retry'));
    await vi.waitFor(() => expect(human().querySelector(`.gone-list li[data-bot="${b.botId}"] button`)?.textContent).toBe(ALLOW_NEW));
    expect(human().querySelector('table.standings')).not.toBeNull();
  });

  it('R5.2-3 (2) and (3): while the lock is this page\'s, the form says why from the start and keeps the way on; once a name is taken, a later lock asks afresh', async () => {
    await handle(ANN, 'RudeWord');
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('handle', ANN.id)).ok).toBe(true);
    const o = page({ first: ANN });
    const saveNew = async (name: string) => {
      o.go('#/');
      type(o.$<HTMLTextAreaElement>('#bot-source'), `function onTick(view, api) { /* ${name} */ }`);
      click(o.$('#new-bot'));
      type(o.$<HTMLInputElement>('#bot-name'), name);
      click(o.$('#save'));
      await vi.waitFor(() => expect(o.$('#display-name')).not.toBeNull());
    };
    await saveNew('First');
    type(o.$<HTMLInputElement>('#display-name'), 'RudeWord2');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#display-name-error').textContent).toBe(`Your display name: ${LOCKED_TEXT}`));
    // Another rule's refusal keeps the way on.
    type(o.$<HTMLInputElement>('#display-name'), 'ab');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#display-name-error').textContent).not.toContain(LOCKED_TEXT));
    expect(o.$('#display-name-skip').hidden).toBe(false);
    click(o.$('#display-name-skip'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved First, version 1.'));
    // The next Save: the lock's sentence beside the field from the start, with the button.
    await saveNew('Second');
    expect(o.$('#display-name-error').hidden).toBe(false);
    expect(o.$('#display-name-error').textContent).toBe(`Your display name: ${LOCKED_TEXT}`);
    expect(o.$('#display-name-skip').hidden).toBe(false);
    // Allowed, a name is taken; removed again, the next Save asks as for anyone, until the lock refuses.
    expect((await supabaseLadder(clientFor(ADM.id)).adminUnlock('handle', ANN.id)).ok).toBe(true);
    type(o.$<HTMLInputElement>('#display-name'), 'Annie');
    submit(o.$('.display-name-form'));
    await vi.waitFor(() => expect(o.$('#save-area').textContent).toBe('Saved Second, version 1.'));
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('handle', ANN.id)).ok).toBe(true);
    await saveNew('Third');
    expect(o.$('#display-name-skip').hidden).toBe(true);
    expect(o.$('#display-name-error').hidden).toBe(true);
  });

  it('R5.2-3 (6): Withdraw\'s line shows after the reload with the focus; a line waits through a failed reload and its Retry', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Leaver');
    await enter(ANN, HUMAN, a.versionId);
    let failNext = false;
    const wrap = (s: BotStore): BotStore => ({
      ...s,
      listBots: async () => {
        if (failNext) {
          failNext = false;
          return { ok: false, message: 'Bot Ladder could not do that: boom' };
        }
        return s.listBots();
      },
    });
    const p = page({ first: ANN, wrapStore: wrap });
    p.go('#/my-bots');
    const item = () => p.$(`.bot-item[data-bot="${a.botId}"]`);
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list .withdraw')).toBeTruthy());
    failNext = true;
    click(item().querySelector<HTMLElement>('.entry-list .withdraw'));
    await vi.waitFor(() => expect(p.text()).toContain('boom'));
    click(byText(p.root, '#other-page button', 'Try again'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-box .save-status')?.textContent).toBe('Withdrew Leaver from Human bots.'));
    expect(document.activeElement).toBe(item().querySelector('.entry-box .save-status'));
  });

  it('R5.2-4: Enter on the version already entered asks nothing and sends nothing, and says what to do, in both tracks', async () => {
    await handle(ANN, 'Ann');
    const h = await savedBot(ANN, 'Samehuman');
    const g = await savedBot(ANN, 'Sameagent');
    await enter(ANN, HUMAN, h.versionId);
    await enter(ANN, AGENT, g.versionId, 'First note.');
    const asked: string[] = [];
    const p = page({ first: ANN, confirm: (t) => (asked.push(t), true) });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$$('.entry-box')).toHaveLength(2));
    const item = (id: string) => p.$(`.bot-item[data-bot="${id}"]`);
    click(item(h.botId).querySelector<HTMLElement>('.enter-ladder'));
    expect(item(h.botId).querySelector('.entry-box .save-status')?.textContent).toBe(ALREADY_ENTERED);
    type(item(g.botId).querySelector<HTMLTextAreaElement>('textarea.entry-note')!, 'A new note.');
    click(item(g.botId).querySelector<HTMLElement>('.enter-ladder'));
    expect(item(g.botId).querySelector('.entry-box .save-status')?.textContent).toBe(ALREADY_ENTERED);
    expect(asked).toEqual([]);
    expect(await su(`select count(*)::int as n from ${SCHEMA}.entries where owner_id = $1`, [ANN.id])).toEqual([{ n: 2 }]);
  });
});

// ---- Manager's re-check at 9608ea4: every list links a bot's name to its page (AC-72), and minor (f) ----------

describe('Manager\'s re-check at 9608ea4', () => {
  it('AC-72, probe 1 by clicks: a withdrawn bot whose replays are gone (one removed, one the too-large mark) is reached from the Rusher\'s list, and renamed from its page', async () => {
    await handle(BOB, 'Bob');
    const q = await savedBot(BOB, 'Quiet bot');
    const e = await enter(BOB, HUMAN, q.versionId);
    await round(HUMAN, [
      { a: V.rusher, b: q.versionId, map: 'open-field', replay: null },
      { a: V.rusher, b: q.versionId, map: 'corridor', replay: { tooLarge: true, bytes: 250_000 } },
    ]);
    expect((await supabaseLadder(clientFor(BOB.id)).withdraw(e)).ok).toBe(true);
    expect((await clientFor(BOB.id).from('bots').update({ name: 'Rude later name' }).eq('id', q.botId)).error).toBeNull();
    const spy = pastTheLadders500(() => ADM.id);
    const p = page({ first: ADM, ladder: spy.store, hub: stubHub() });
    // #/ladder, then the Rusher's row, then the withdrawn bot's name in its rows: no Watch in either.
    p.go('#/ladder');
    await vi.waitFor(() => expect(p.$('table.standings')).not.toBeNull());
    const rusher = p.$$('table.standings a.bot-link').find((a) => a.textContent === 'Rusher')!;
    p.go(rusher.getAttribute('href')!);
    await vi.waitFor(() => expect(p.$('table.matches')).not.toBeNull());
    const rows = p.$$('table.matches tbody tr').filter((r) => r.textContent?.includes('Rude later name'));
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.querySelector('a.watch'))).toEqual([null, null]);
    expect(rows.map((r) => r.lastElementChild?.textContent).sort()).toEqual([NO_LONGER_KEPT, TOO_LARGE].sort());
    for (const r of rows) {
      const link = r.querySelector<HTMLAnchorElement>('td a.bot-link')!;
      expect(link.textContent).toBe('Rude later name');
      expect(link.getAttribute('href')).toBe(`#/bot/${HUMAN}/${q.botId}`);
      expect(r.querySelector('td')?.textContent).toBe('Rude later name (Bob)');
    }
    p.go(rows[0].querySelector('td a.bot-link')!.getAttribute('href')!);
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(REMOVE_NAME_ADMIN));
    removeName(p.$('#bot-admin-name'));
    await vi.waitFor(() => expect(p.$('#bot-heading').textContent).toBe('Renamed bot'));
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [q.botId])).toEqual([{ name: 'Renamed bot' }]);
    // Each opponent in the bot's own list links back too.
    expect(p.$$('table.matches td a.bot-link').map((a) => a.getAttribute('href'))).toEqual([`#/bot/${HUMAN}/${BOT_ID.rusher}`, `#/bot/${HUMAN}/${BOT_ID.rusher}`]);
  });

  it('the class page\'s match list and the panel\'s list of bots that left link each bot to its page', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Links class');
    if (!cls.ok) throw new Error(cls.message);
    await round(cls.value.id, [{ a: V.rusher, b: V.turtler, map: 'corridor', replay: null, aFirst: false }]);
    const t = page({ first: TEA });
    t.go(`#/class/${cls.value.id}`);
    await vi.waitFor(() => expect(t.$('#class-matches table')).not.toBeNull());
    expect([...t.$('#class-matches tbody tr').querySelectorAll('td a.bot-link')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Turtler', `#/bot/${cls.value.id}/00000000-0000-4000-b000-000000000003`],
      ['Rusher', `#/bot/${cls.value.id}/${BOT_ID.rusher}`],
    ]);
    const b = await goneBot(BOB, 'Linkedgone');
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector(`.gone-list li[data-bot="${b.botId}"] a.bot-link`)?.getAttribute('href')).toBe(`#/bot/${HUMAN}/${b.botId}`));
  });
});

// ---- Code review round 3 (R5.3-2, R5.3-3): the nearest forms, the surviving mutations, four small points -------

describe('code review round 3 of milestone 5', () => {

  it('R5.3-2 (4): on a person\'s bot page, a signed-in person who is not an admin sees nothing of the admin\'s action, and a visitor\'s page never asks is_admin()', async () => {
    await handle(ANN, 'Ann');
    const a = await goneBot(ANN, 'Plainbot');
    // The non-admin's own is_admin() answer is waited for, not the clock (R5.F1-2).
    // (The top bar's Admin link asks too: every call made is waited for.)
    let answered = 0;
    const mine = spyLadder({ isAdmin: async () => supabaseLadder(clientFor(ANN.id)).isAdmin().finally(() => answered++) }, () => ANN.id);
    const o = page({ first: ANN, ladder: mine.store });
    o.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(o.$('table.matches')).not.toBeNull());
    await vi.waitFor(() => expect(answered).toBe(2));
    expect(mine.count('isAdmin')).toBe(2);
    expect(mine.count('adminLocks')).toBe(0);
    expect(o.$('#bot-admin').childElementCount).toBe(0);
    expect(o.$('#bot-admin').textContent).toBe('');
    const spy = spyLadder({}, () => null);
    const v = page({ ladder: spy.store });
    v.go(`#/bot/${HUMAN}/${a.botId}`);
    // Signed out, the page returns before any request: nothing to wait for.
    await vi.waitFor(() => expect(v.$('table.matches')).not.toBeNull());
    expect(spy.count('isAdmin')).toBe(0);
    expect(spy.count('adminLocks')).toBe(0);
  });

  it('R5.3-2 (4) and R5.3-3 (2): a failed read of the locks on the bot page offers Retry; a refused click gives the button back with the reason', async () => {
    await handle(ANN, 'Ann');
    const a = await goneBot(ANN, 'Failbot');
    let locksFail = true;
    let hideFail = true;
    const real = supabaseLadder(clientFor(ADM.id));
    const spy = spyLadder(
      {
        adminLocks: async () => (locksFail ? { ok: false as const, message: 'Bot Ladder could not do that: boom' } : real.adminLocks()),
        adminHide: async (k: Parameters<LadderStore['adminHide']>[0], id: string) => (hideFail ? { ok: false as const, message: 'Bot Ladder could not do that: refused' } : real.adminHide(k, id)),
      },
      () => ADM.id,
    );
    const p = page({ first: ADM, ladder: spy.store });
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-admin').textContent).toContain('Could not read what an admin removed. Bot Ladder could not do that: boom'));
    locksFail = false;
    click(byText(p.$('#bot-admin'), 'button', 'Retry'));
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(REMOVE_NAME_ADMIN));
    removeName(p.$('#bot-admin-name'));
    await vi.waitFor(() => expect(p.$('#bot-admin-status').textContent).toBe('Bot Ladder could not do that: refused'));
    expect(p.$<HTMLButtonElement>('#bot-admin-name').disabled).toBe(false);
    hideFail = false;
    removeName(p.$('#bot-admin-name'));
    await vi.waitFor(() => expect(p.$('#bot-heading').textContent).toBe('Renamed bot'));
  });

  it('R5.3-3 (3): the bot page\'s "Remove name (admin)" asks in the page; Cancel and Escape do nothing, only its yes removes the name', async () => {
    await handle(ANN, 'Ann');
    const a = await goneBot(ANN, 'Askbot');
    const spy = spyLadder({}, () => ADM.id);
    const root = document.createElement('div');
    document.body.append(root);
    const confirm = vi.spyOn(window, 'confirm');
    mountBotPage(root, { ladder: spy.store, person: ADM, live: () => true }, HUMAN, a.botId);
    await vi.waitFor(() => expect(root.querySelector('#bot-admin-name')?.textContent).toBe(REMOVE_NAME_ADMIN));
    const b = root.querySelector<HTMLButtonElement>('#bot-admin-name')!;
    // Its accessible name says which bot.
    expect(b.getAttribute('aria-label')).toBe('Remove name (admin): Askbot');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    b.click();
    const q = root.querySelector<HTMLElement>('#bot-admin .ask-question')!;
    expect(q.textContent).toBe('Remove the name "Askbot"? It becomes "Renamed bot" and its owner cannot choose another until you allow a new one.');
    expect(document.activeElement).toBe(q);
    expect(b.getAttribute('aria-expanded')).toBe('true');
    const group = root.querySelector<HTMLElement>('#bot-admin .ask')!;
    expect(group.getAttribute('role')).toBe('group');
    expect(group.getAttribute('aria-labelledby')).toBe(q.id);
    expect(root.querySelector('#bot-admin .ask-yes')?.textContent).toBe('Remove name');
    expect(root.querySelector('#bot-admin .ask-yes')?.getAttribute('aria-label')).toBe('Remove name: Askbot');
    // Cancel closes it, gives the focus back and removes nothing.
    click(root.querySelector<HTMLElement>('#bot-admin .ask-cancel'));
    expect(root.querySelector('#bot-admin .ask')).toBeNull();
    expect(document.activeElement).toBe(b);
    expect(b.getAttribute('aria-expanded')).toBe('false');
    // Escape the same; the button again closes it too.
    b.click();
    root.querySelector('#bot-admin .ask-question')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(root.querySelector('#bot-admin .ask')).toBeNull();
    expect(document.activeElement).toBe(b);
    b.click();
    root.querySelector('#bot-admin .ask-question')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(root.querySelector('#bot-admin .ask')).not.toBeNull();
    b.click();
    expect(root.querySelector('#bot-admin .ask')).toBeNull();
    expect(spy.count('adminHide')).toBe(0);
    expect(confirm).not.toHaveBeenCalled();
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [a.botId])).toEqual([{ name: 'Askbot' }]);
    // Its yes removes the name.
    b.click();
    click(root.querySelector<HTMLElement>('#bot-admin .ask-yes'));
    await vi.waitFor(() => expect(root.querySelector('#bot-heading')?.textContent).toBe('Renamed bot'));
    expect(spy.count('adminHide')).toBe(1);
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('R5.3-2 (4): Enter on a withdrawn version enters it again, and a version entered in one ladder can be entered in another', async () => {
    await handle(ANN, 'Ann');
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Second ladder');
    if (!cls.ok) throw new Error(cls.message);
    expect((await supabaseLadder(clientFor(ANN.id)).joinClass(cls.value.joinCode)).ok).toBe(true);
    const w = await savedBot(ANN, 'Backagain');
    const e = await enter(ANN, HUMAN, w.versionId);
    expect((await supabaseLadder(clientFor(ANN.id)).withdraw(e)).ok).toBe(true);
    const asked: string[] = [];
    const p = page({ first: ANN, confirm: (t) => (asked.push(t), true) });
    p.go('#/my-bots');
    const item = () => p.$(`.bot-item[data-bot="${w.botId}"]`);
    await vi.waitFor(() => expect(item()?.querySelector('.enter-ladder')).toBeTruthy());
    click(item().querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')?.textContent).toContain('Human bots: version 1, pending'));
    // The same version, now pending in Human bots, into the class ladder.
    const sel = item().querySelector<HTMLSelectElement>('select.entry-ladder')!;
    sel.value = cls.value.id;
    sel.dispatchEvent(new Event('change'));
    click(item().querySelector<HTMLElement>('.enter-ladder'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list')?.textContent).toContain('Second ladder: version 1, pending'));
    expect(asked).toEqual([]);
  });

  it('R5.3-2 (1) and (2): a version rejected in that ladder is refused in the database\'s words before any question; an agent bot\'s entered version with its note removed says "already entered", not that a note is needed', async () => {
    await handle(ANN, 'Ann');
    const r = await savedBot(ANN, 'Rejbot');
    await enter(ANN, HUMAN, r.versionId);
    await su(`update ${SCHEMA}.entries set status = 'rejected', reject_reason = 'It forfeited every match of a round.' where version_id = $1`, [r.versionId]);
    const v2 = await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(r.botId, 'function onTick(view, api) { /* rej v2 */ }');
    if (!v2.ok || v2.value === 'unchanged') throw new Error('no version 2');
    await enter(ANN, HUMAN, v2.value.id);
    const g = await savedBot(ANN, 'Notebot');
    await enter(ANN, AGENT, g.versionId, 'A note.');
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('note', g.botId)).ok).toBe(true);
    const asked: string[] = [];
    const p = page({ first: ANN, confirm: (t) => (asked.push(t), true) });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$$('.entry-box')).toHaveLength(2));
    const item = (id: string) => p.$(`.bot-item[data-bot="${id}"]`);
    const versions = item(r.botId).querySelector<HTMLSelectElement>('select[aria-label^="Version of"]')!;
    versions.value = r.versionId;
    click(item(r.botId).querySelector<HTMLElement>('.enter-ladder'));
    expect(item(r.botId).querySelector('.entry-box .save-status')?.textContent).toBe(REJECTED_HERE);
    expect(item(g.botId).querySelector<HTMLTextAreaElement>('textarea.entry-note')!.value).toBe('');
    click(item(g.botId).querySelector<HTMLElement>('.enter-ladder'));
    expect(item(g.botId).querySelector('.entry-box .save-status')?.textContent).toBe(ALREADY_ENTERED);
    expect(item(g.botId).querySelector<HTMLElement>('.note-box .save-error')!.hidden).toBe(true);
    expect(asked).toEqual([]);
    expect(await su(`select count(*)::int as n from ${SCHEMA}.entries where owner_id = $1`, [ANN.id])).toEqual([{ n: 3 }]);
  });

  it('R5.3-2 (3): when a ladder read fails in the reload after Withdraw, the line stays under the bot with the focus, and "Try again" keeps it', async () => {
    await handle(ANN, 'Ann');
    const w = await savedBot(ANN, 'Wbot');
    await enter(ANN, HUMAN, w.versionId);
    let failNext = false;
    const real = () => supabaseLadder(clientFor(ANN.id));
    const spy = spyLadder(
      {
        myEntries: async () => {
          if (failNext) {
            failNext = false;
            return { ok: false as const, message: 'Network error.' };
          }
          return real().myEntries();
        },
      },
      () => ANN.id,
    );
    const p = page({ first: ANN, ladder: spy.store });
    p.go('#/my-bots');
    const item = () => p.$(`.bot-item[data-bot="${w.botId}"]`);
    await vi.waitFor(() => expect(item()?.querySelector('.entry-list .withdraw')).toBeTruthy());
    failNext = true;
    click(item().querySelector<HTMLElement>('.entry-list .withdraw'));
    await vi.waitFor(() => expect(p.text()).toContain('The ladders could not be read: Network error.'));
    const line = () => item().querySelector<HTMLElement>('.entry-notice');
    expect(line()?.textContent).toBe('Withdrew Wbot from Human bots.');
    expect(document.activeElement).toBe(line());
    click(p.$('button.entries-again'));
    await vi.waitFor(() => expect(item()?.querySelector('.entry-box')).toBeTruthy());
    expect(line()?.textContent).toBe('Withdrew Wbot from Human bots.');
    expect(document.activeElement).toBe(line());
  });

  it('R5.3-3 (1): the panel\'s ladder line does not double a round note\'s full stop', async () => {
    const id = await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
    await su(`update ${SCHEMA}.rounds set note = 'No such ladder.' where id = $1`, [id]);
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()?.querySelector('.ladder-summary')?.textContent).toContain('Note: No such ladder.'));
    expect(human().querySelector('.ladder-summary')?.textContent).not.toContain('..');
  });
});

// ---- The one diff check of 3d40c2a..d63dc47 (review-m5-fix2.md) ---------------------------------------------------

describe('the fix check after 0004 joined', () => {
  it('R5.F2-3: a taught ladder deleted between the two reads is left out of the class list and the export; another failure still fails them', async () => {
    await handle(TEA, 'Teacher');
    const kept = await supabaseLadder(clientFor(TEA.id)).createClass('Kept class');
    const gone = await supabaseLadder(clientFor(TEA.id)).createClass('Gone class');
    if (!kept.ok || !gone.ok) throw new Error('no ladders');
    const NEVER = '00000000-0000-4000-8000-00000000dead';
    let mode: 'gone' | 'error' = 'gone';
    // The second read meets the ladder as deleted (an id class_join_code does not know), or an error that is not "Not found".
    const racing: StoreClient = {
      from: (t) => clientFor(TEA.id).from(t),
      rpc: (f, a) =>
        f === 'class_join_code' && (a as { p_ladder?: string })?.p_ladder === gone.value.id
          ? mode === 'gone'
            ? clientFor(TEA.id).rpc(f, { p_ladder: NEVER })
            : clientFor(TEA.id).rpc('no_such_function', {})
          : clientFor(TEA.id).rpc(f, a),
    };
    const list = await supabaseLadder(racing).myClasses(TEA.id);
    expect(list).toEqual({ ok: true, value: [{ id: kept.value.id, name: 'Kept class', role: 'teacher', joinCode: kept.value.joinCode }] });
    const exported = await supabaseStore(racing, TEA.id).exportData();
    if (!exported.ok) throw new Error(exported.message);
    expect(exported.value.teaching).toEqual([expect.objectContaining({ id: kept.value.id, name: 'Kept class', join_code: kept.value.joinCode })]);
    mode = 'error';
    expect((await supabaseLadder(racing).myClasses(TEA.id)).ok).toBe(false);
    expect((await supabaseStore(racing, TEA.id).exportData()).ok).toBe(false);
  });

  it('Manager\'s minor: the admin\'s people list is headed for both kinds of person in it', async () => {
    const p = page({ first: ADM, hub: stubHub() });
    p.go('#/admin');
    await vi.waitFor(() => expect(p.$('table.people')).not.toBeNull());
    expect(p.$$('#other-page h3').map((h) => h.textContent)).toContain('People who signed in or set a display name');
  });
});

// ---- Carried to milestone 6 (review-index.md): R5.F1-1 -----------------------------------------------------------

describe('milestone 6: findings carried from milestone 5', () => {
  it('R5.F1-1: a version whose rejected entry was later withdrawn is refused in the database\'s words, with no question', async () => {
    await handle(ANN, 'Ann');
    const r = await savedBot(ANN, 'Rejwbot');
    const e = await enter(ANN, HUMAN, r.versionId);
    await su(`update ${SCHEMA}.entries set status = 'rejected', reject_reason = 'It forfeited every match of a round.' where id = $1`, [e]);
    expect((await supabaseLadder(clientFor(ANN.id)).withdraw(e)).ok).toBe(true);
    expect(await su(`select status, reject_reason is not null as reason from ${SCHEMA}.entries where id = $1`, [e])).toEqual([{ status: 'withdrawn', reason: true }]);
    const v2 = await supabaseStore(clientFor(ANN.id), ANN.id).saveVersion(r.botId, 'function onTick(view, api) { /* rejw v2 */ }');
    if (!v2.ok || v2.value === 'unchanged') throw new Error('no version 2');
    await enter(ANN, HUMAN, v2.value.id);
    const asked: string[] = [];
    const p = page({ first: ANN, confirm: (t) => (asked.push(t), true) });
    p.go('#/my-bots');
    const item = () => p.$(`.bot-item[data-bot="${r.botId}"]`);
    await vi.waitFor(() => expect(item()?.querySelector('.entry-box')).toBeTruthy());
    item().querySelector<HTMLSelectElement>('select[aria-label^="Version of"]')!.value = r.versionId;
    click(item().querySelector<HTMLElement>('.enter-ladder'));
    expect(item().querySelector('.entry-box .save-status')?.textContent).toBe(REJECTED_HERE);
    expect(asked).toEqual([]);
  });
});

describe('milestone 7: the minors carried from milestone 6b', () => {
  it('R6b.2-3 (2) and Manager\'s (e): a bot\'s page says "Win rate: no games yet." with no games, and "1 win" and "1 loss" in the singular', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Singular');
    await enter(ANN, HUMAN, a.versionId);
    const p = page();
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-info').textContent).toContain('Win rate: no games yet.'));
    expect(p.$('#bot-info').textContent).toContain('rating 1000: 0 wins, 0 draws, 0 losses in 0 rounds. Win rate: no games yet.');
    await su(`update ${SCHEMA}.entries set wins = 1, draws = 0, losses = 1, rounds = 1, status = 'active' where version_id = $1`, [a.versionId]);
    const q = page();
    q.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(q.$('#bot-info').textContent).toMatch(/: 1 win, 0 draws, 1 loss in 1 round\. Win rate /));
    expect(q.$('#bot-info').textContent).not.toContain('no games yet');
    // The nearest cases: none and more than one keep the plural.
    expect([counted(0, 'win', 'wins'), counted(1, 'win', 'wins'), counted(2, 'loss', 'losses')]).toEqual(['0 wins', '1 win', '2 losses']);
  });

  it('R6b.2-2: the match page\'s two links to the bots\' pages are 44 px bot links', async () => {
    await round(HUMAN, [{ a: V.rusher, b: V.turtler, map: 'open-field', replay: houseReplay }]);
    const id = await matchId(HUMAN, 'open-field');
    const p = page();
    p.go(`#/match/${HUMAN}/${id}`);
    await vi.waitFor(() => expect(p.$$('#match-line a')).toHaveLength(2));
    expect(p.$$('#match-line a').map((x) => x.className)).toEqual(['bot-link', 'bot-link']);
    expect(p.$$('#match-line a').map((x) => x.textContent).sort()).toEqual(['Rusher', 'Turtler']);
  });

  it('Manager\'s (c): each class on the Classes list is a 44 px class link', async () => {
    await handle(TEA, 'Teacher');
    const cls = await supabaseLadder(clientFor(TEA.id)).createClass('Period 7');
    if (!cls.ok) throw new Error(cls.message);
    const t = page({ first: TEA });
    t.go('#/classes');
    await vi.waitFor(() => expect(t.$$('.class-list a')).toHaveLength(1));
    expect(t.$$('.class-list a').map((x) => [x.className, x.getAttribute('href'), x.textContent])).toEqual([['class-link', `#/class/${cls.value.id}`, 'Period 7']]);
    expect(readFileSync('src/styles.css', 'utf8')).toContain('a.class-link { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; }');
  });
});

// ---- The bot page's rename (2026-12-11): the owner renames their own bot; an admin's removal is asked in the page --

describe('a bot\'s page: its owner\'s rename, and the admin\'s "Remove name (admin)" for other people\'s bots', () => {
  it('an admin on their own bot\'s page gets a real rename, never the admin\'s removal; the heading follows and the status line says so', async () => {
    await handle(ADM, 'Admin');
    const a = await goneBot(ADM, 'My own bot');
    const asked: string[] = [];
    const p = page({ first: ADM, hub: stubHub(), confirm: (t) => (asked.push(t), true) });
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-rename-name')).not.toBeNull());
    const field = p.$<HTMLInputElement>('#bot-rename-name');
    expect(field.value).toBe('My own bot');
    expect(field.maxLength).toBe(40);
    expect(p.$(`label[for="bot-rename-name"]`).textContent).toBe('New name for My own bot');
    expect(field.getAttribute('aria-describedby')).toBe('bot-rename-error');
    expect(p.$('#bot-rename').textContent).toBe('Rename');
    expect(p.$('#bot-rename').getAttribute('aria-label')).toBe('Rename: My own bot');
    // The admin's action waits for is_admin() and the locks; once they are read, it is still not there.
    await new Promise<void>((r) => setTimeout(r, 50));
    expect(p.$('#bot-admin-name')).toBeNull();
    expect(p.text()).not.toContain(REMOVE_NAME_ADMIN);
    // A name the rules refuse says so, and changes nothing.
    type(field, '');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$('#bot-rename-status').textContent).toBe(NAME_RULE));
    expect(p.$('#bot-heading').textContent).toBe('My own bot');
    type(field, '  Better bot ');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$('#bot-rename-status').textContent).toBe('Renamed to Better bot.'));
    expect(p.$('#bot-rename-status').getAttribute('role')).toBe('status');
    expect(p.$('#bot-heading').textContent).toBe('Better bot');
    expect(field.value).toBe('Better bot');
    expect(p.$(`label[for="bot-rename-name"]`).textContent).toBe('New name for Better bot');
    expect(p.$('#bot-rename').getAttribute('aria-label')).toBe('Rename: Better bot');
    expect(p.$<HTMLElement>('#bot-rename-error').hidden).toBe(true);
    expect(asked).toEqual([]);
    expect(await su(`select name from ${SCHEMA}.bots where id = $1`, [a.botId])).toEqual([{ name: 'Better bot' }]);
    expect(await su(`select count(*)::int as n from ${SCHEMA}.moderation_locks`)).toEqual([{ n: 0 }]);
    // A person who is not an admin gets the same on their own bot; other people's bots have no rename.
    const b = await goneBot(ANN, 'Anns bot');
    const o = page({ first: ANN });
    o.go(`#/bot/${HUMAN}/${b.botId}`);
    await vi.waitFor(() => expect(o.$<HTMLInputElement>('#bot-rename-name')?.value).toBe('Anns bot'));
    o.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(o.$('table.matches')).not.toBeNull());
    await new Promise<void>((r) => setTimeout(r, 20));
    expect(o.$('#bot-rename-name')).toBeNull();
    expect(o.$('#bot-own').childElementCount).toBe(0);
  });

  it('the owner\'s rename of a bot whose name an admin removed is refused beside the field in the database\'s words; an admin owner gets "Allow a new one" there, then the rename goes through', async () => {
    await handle(ADM, 'Admin');
    const a = await goneBot(ADM, 'Locked one');
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('bot_name', a.botId)).ok).toBe(true);
    const p = page({ first: ADM, hub: stubHub() });
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-admin-name')?.textContent).toBe(ALLOW_NEW));
    expect(p.$<HTMLInputElement>('#bot-rename-name').value).toBe('Renamed bot');
    type(p.$<HTMLInputElement>('#bot-rename-name'), 'Locked one');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$<HTMLElement>('#bot-rename-error').hidden).toBe(false));
    expect(p.$('#bot-rename-error').textContent).toBe(`The name of this bot: ${LOCKED_TEXT}`);
    expect(p.$('#bot-rename-error').getAttribute('role')).toBe('alert');
    expect(p.$('#bot-heading').textContent).toBe('Renamed bot');
    click(p.$('#bot-admin-name'));
    // "Allow a new one" asks nothing; the page is drawn again with its focus on the admin's line.
    // Drawn again: the lock is gone, so the admin's line is empty, and the rename is back.
    await vi.waitFor(() => expect(p.$('#bot-admin-name') === null && p.$('#bot-rename-name') !== null).toBe(true));
    expect(await su(`select count(*)::int as n from ${SCHEMA}.moderation_locks`)).toEqual([{ n: 0 }]);
    await new Promise<void>((r) => setTimeout(r, 50));
    expect(p.$('#bot-admin-name')).toBeNull();
    type(p.$<HTMLInputElement>('#bot-rename-name'), 'Kind one');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$('#bot-heading').textContent).toBe('Kind one'));
    expect(p.$<HTMLElement>('#bot-rename-error').hidden).toBe(true);
    // A non-admin owner reads the same refusal and has no admin line.
    const b = await goneBot(ANN, 'Anns locked');
    expect((await supabaseLadder(clientFor(ADM.id)).adminHide('bot_name', b.botId)).ok).toBe(true);
    const o = page({ first: ANN });
    o.go(`#/bot/${HUMAN}/${b.botId}`);
    await vi.waitFor(() => expect(o.$('#bot-rename-name')).not.toBeNull());
    type(o.$<HTMLInputElement>('#bot-rename-name'), 'Anns locked');
    click(o.$('#bot-rename'));
    await vi.waitFor(() => expect(o.$('#bot-rename-error').textContent).toBe(`The name of this bot: ${LOCKED_TEXT}`));
    expect(o.$('#bot-admin-name')).toBeNull();
  });

  it('the editor holding the bot takes its new name; a failed read of whose bot it is offers Retry and no admin action', async () => {
    await handle(ADM, 'Admin');
    const a = await goneBot(ADM, 'Edited bot');
    let failOwn = true;
    const p = page({
      first: ADM,
      hub: stubHub(),
      wrapStore: (s) => ({ ...s, ownBotName: async (id: string) => (failOwn ? { ok: false as const, message: 'Bot Ladder could not do that: boom' } : s.ownBotName(id)) }),
    });
    p.go('#/my-bots');
    await vi.waitFor(() => expect(p.$(`.bot-item[data-bot="${a.botId}"] .open-version`)).not.toBeNull());
    click(p.$(`.bot-item[data-bot="${a.botId}"] .open-version`));
    await vi.waitFor(() => expect(p.$<HTMLInputElement>('#bot-name').value).toBe('Edited bot'));
    p.go(`#/bot/${HUMAN}/${a.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-own').textContent).toContain('Could not read whether this bot is yours. Bot Ladder could not do that: boom'));
    await new Promise<void>((r) => setTimeout(r, 50));
    expect(p.$('#bot-admin-name')).toBeNull();
    failOwn = false;
    click(byText(p.$('#bot-own'), 'button', 'Retry'));
    await vi.waitFor(() => expect(p.$('#bot-rename-name')).not.toBeNull());
    type(p.$<HTMLInputElement>('#bot-rename-name'), 'Edited again');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$('#bot-rename-status').textContent).toBe('Renamed to Edited again.'));
    p.go('#/');
    expect(p.$<HTMLInputElement>('#bot-name').value).toBe('Edited again');
    // Another bot's rename leaves the editor's name alone.
    const b = await goneBot(ADM, 'Second own');
    p.go(`#/bot/${HUMAN}/${b.botId}`);
    await vi.waitFor(() => expect(p.$('#bot-rename-name')).not.toBeNull());
    type(p.$<HTMLInputElement>('#bot-rename-name'), 'Second renamed');
    click(p.$('#bot-rename'));
    await vi.waitFor(() => expect(p.$('#bot-heading').textContent).toBe('Second renamed'));
    p.go('#/');
    expect(p.$<HTMLInputElement>('#bot-name').value).toBe('Edited again');
  });

  it('the admin panel labels the same action "Remove name (admin)", names the bot, asks in the page and never with confirm; Cancel removes nothing', async () => {
    await handle(ANN, 'Ann');
    const a = await savedBot(ANN, 'Panel bot');
    await enter(ANN, HUMAN, a.versionId);
    const asked: string[] = [];
    const p = page({ first: ADM, hub: stubHub(), confirm: (t) => (asked.push(t), true) });
    p.go('#/admin');
    const human = () => p.$$('.admin-ladder').find((l) => l.querySelector('h4')?.textContent === 'Human bots')!;
    await vi.waitFor(() => expect(human()).toBeTruthy());
    click(human().querySelector<HTMLElement>('.show-entries'));
    await vi.waitFor(() => expect(human().querySelector('button[data-kind="bot_name"]')).not.toBeNull());
    const b = human().querySelector<HTMLElement>('button[data-kind="bot_name"]')!;
    expect(b.textContent).toBe(REMOVE_NAME_ADMIN);
    expect(b.getAttribute('aria-label')).toBe('Remove name (admin): Panel bot');
    click(b);
    const q = b.closest('.mod')!.querySelector<HTMLElement>('.ask-question')!;
    expect(q.textContent).toBe('Remove the name "Panel bot"? It becomes "Renamed bot" and its owner cannot choose another until you allow a new one.');
    expect(document.activeElement).toBe(q);
    click(b.closest('.mod')!.querySelector<HTMLElement>('.ask-cancel'));
    expect(b.closest('.mod')!.querySelector('.ask')).toBeNull();
    expect(document.activeElement).toBe(b);
    expect(asked).toEqual([]);
    expect(await su(`select count(*)::int as n from ${SCHEMA}.moderation_locks`)).toEqual([{ n: 0 }]);
    // The other removals keep their own question (the entry's Withdraw here).
    click(human().querySelector<HTMLElement>('button[data-kind="entry"]'));
    expect(asked).toEqual(['Withdraw the entry of "Panel bot"? It stops playing; its owner can enter a new version.']);
    expect(readFileSync('src/styles.css', 'utf8')).toContain('button { min-height: 44px; min-width: 44px;');
  });
});
