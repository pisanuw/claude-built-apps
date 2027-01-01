// @vitest-environment jsdom
/**
 * The page keeps one sign-in client, and its session follows whoever is signed in in this browser. Here src/main.ts
 * itself runs, over supabase-js and the migrations on PGlite (test/pglite-rest.ts), while another tab signs Ann out
 * and Bob in: the stored session changes and this page, which still shows Ann, has not heard of it yet. A press made
 * in Ann's page must reach Ann's account or no account. Nothing here imports the fix, so the same file run over the
 * code before it shows each press landing in Bob's account.
 */
import { Blob as NodeBlob } from 'node:buffer';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Replay } from '../src/core/index.ts';
import { house, replayOf } from './helpers.ts';
import { PgRest, SCHEMA, subjectOf, tokenFor } from './pglite-rest.ts';

const ANN = '00000000-0000-4000-8000-0000000000aa';
const BOB = '00000000-0000-4000-8000-0000000000bb';
const NOT_SENT = 'This browser could not confirm the sign-in for this account, so the request was not sent. Someone else may have signed in here. Copy any code you have not saved, then check which account is signed in, at the top of the page, before you try again.';
/** The page asks for the session for about a second before it refuses. */
const SOON = { timeout: 8000, interval: 10 };

let rest: PgRest;
let replay: Replay;
const su = async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rest.db.query<R>(sql, params)).rows;

/** Every Data API request of the page, as "METHOD path as Ann". */
let sent: string[] = [];
let answer: typeof fetch;
/** Runs once `request` ("GET players") has been answered, before the page hears the answer. */
let after: { request: string; run: () => void } | null = null;
/** Auth's answer to a refresh of the stored session. */
let refresh: (() => unknown) | null = null;
let files: NodeBlob[] = [];
let hosts = 0;
let key = '';

const nameOf = (id: string | null) => (id === ANN ? 'Ann' : id === BOB ? 'Bob' : 'nobody');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function sessionOf(user: string, seconds = 3600, token = tokenFor(user)) {
  return { access_token: token, token_type: 'bearer', expires_in: seconds, expires_at: Math.floor(Date.now() / 1000) + seconds, refresh_token: `refresh-${nameOf(user)}`, user: { id: user, email: `${nameOf(user).toLowerCase()}@example.com`, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' } };
}
/** The session another tab leaves in the storage every tab of the site reads. */
const store = (s: ReturnType<typeof sessionOf>) => localStorage.setItem(key, JSON.stringify(s));
const bobSignsIn = () => store(sessionOf(BOB));

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const e = document.querySelector<T>(sel);
  if (!e) throw new Error(`no ${sel}`);
  return e;
};
const type = (sel: string, v: string) => {
  const e = $<HTMLInputElement>(sel);
  e.value = v;
  e.dispatchEvent(new Event('input'));
};
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';

/** The page at `hash`, opened with `session` in storage. */
async function open(hash: string, session: ReturnType<typeof sessionOf> | null): Promise<void> {
  const host = `t${++hosts}`;
  key = `sb-${host}-auth-token`;
  vi.stubEnv('VITE_SUPABASE_URL', `https://${host}.example.test`);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  if (session) store(session);
  window.location.hash = hash;
  document.body.innerHTML = '<div id="app"></div>';
  vi.resetModules();
  await import('../src/main.ts');
}

/** Ann's page at `hash`, once it shows her signed in and has asked what it asks at the start. */
async function annsPage(hash: string): Promise<void> {
  await open(hash, sessionOf(ANN));
  await vi.waitFor(() => {
    expect($('#my-bots-link').hidden).toBe(false);
    expect(sent).toContain('POST rpc/touch_visit as Ann');
    expect(sent).toContain('POST rpc/is_admin as Ann');
  }, SOON);
  if (hash === '#/my-bots')
    await vi.waitFor(() => {
      expect(text('#bots-list')).toContain('Ann bot');
      expect(document.querySelector('.open-replay')).not.toBeNull();
    }, SOON);
}

/** What each of the two keeps, read past the API. */
async function kept(user: string) {
  const names = async (sql: string) => (await su<{ n: string }>(sql, [user])).map((r) => r.n);
  return {
    handle: (await names(`select handle as n from ${SCHEMA}.players where user_id = $1 and handle is not null`))[0] ?? null,
    bots: await names(`select name as n from ${SCHEMA}.bots where owner_id = $1 order by name`),
    replays: await names(`select label as n from ${SCHEMA}.saved_replays where user_id = $1 order by label`),
    classes: await names(`select name as n from ${SCHEMA}.ladders where owner_id = $1 order by name`),
  };
}
const ANNS = { handle: 'Ann', bots: ['Ann bot'], replays: ['Ann replay'], classes: [] };
const BOBS = { handle: null, bots: ['Bob bot'], replays: ['Bob replay'], classes: [] };
const asBob = () => sent.filter((s) => s.endsWith(' as Bob'));

beforeAll(async () => {
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    return new Proxy({}, { get: (_t, k) => (k === 'canvas' ? this : () => {}), set: () => true });
  } as unknown as HTMLCanvasElement['getContext'];
  rest = await PgRest.start();
  await rest.addUser(ANN, 'ann@example.com');
  await rest.addUser(BOB, 'bob@example.com');
  answer = rest.fetch();
  replay = await replayOf(house('rusher'), house('turtler'), 'open-field', 1, { keepLogs: false });
}, 60_000);
afterAll(async () => {
  await rest.db.close();
});

beforeEach(async () => {
  await su(`delete from ${SCHEMA}.ladders where kind = 'class'`);
  await su(`delete from ${SCHEMA}.bots where owner_id is not null`);
  for (const t of ['players', 'saved_replays', 'visits']) await su(`delete from ${SCHEMA}.${t}`);
  await su(`insert into ${SCHEMA}.players (user_id, handle) values ($1, 'Ann')`, [ANN]);
  for (const [id, n] of [[ANN, 'Ann'], [BOB, 'Bob']]) {
    await su(`insert into ${SCHEMA}.bots (owner_id, name) values ($1, $2)`, [id, `${n} bot`]);
    await su(`insert into ${SCHEMA}.saved_replays (user_id, label, replay) values ($1, $2, $3)`, [id, `${n} replay`, JSON.stringify(replay)]);
  }
  sent = [];
  after = null;
  refresh = null;
  files = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  URL.createObjectURL = (b) => {
    files.push(b as unknown as NodeBlob);
    return 'blob:export';
  };
  URL.revokeObjectURL = () => {};
  // jsdom's Blob cannot be read back.
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('fetch', (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (u.pathname === '/auth/v1/token' && refresh) return json(refresh());
    if (!u.pathname.startsWith('/rest/v1/')) return json(null);
    const h = new Headers(init?.headers);
    // The template's own profile call (src/lib/auth.ts) is of the platform's schema, not this app's.
    if ((h.get('content-profile') ?? h.get('accept-profile')) !== SCHEMA) return json(null);
    const request = `${init?.method ?? 'GET'} ${u.pathname.replace('/rest/v1/', '')}`;
    sent.push(`${request} as ${nameOf(subjectOf(h.get('authorization') ?? undefined))}`);
    const r = await answer(input, init);
    if (after?.request === request) {
      const { run } = after;
      after = null;
      run();
    }
    return r;
  }) as typeof fetch);
});
afterEach(async () => {
  const { getSupabase } = await import('../src/lib/supabase.ts');
  await getSupabase().auth.stopAutoRefresh();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('another tab signs Bob in between the page\'s last answer and a press in Ann\'s page', () => {
  it('control: Ann alone saves, exports and deletes in her own account', async () => {
    await annsPage('#/');
    type('#bot-source', 'function onTick() { /* hers */ }');
    type('#bot-name', 'Second');
    $('#save').click();
    await vi.waitFor(() => expect(text('#save-area')).toBe('Saved Second, version 1.'), SOON);
    expect(await kept(ANN)).toEqual({ ...ANNS, bots: ['Ann bot', 'Second'] });
    window.location.hash = '#/my-bots';
    await vi.waitFor(() => expect(text('#bots-list')).toContain('Second'), SOON);
    $('#export-data').click();
    await vi.waitFor(() => expect(text('#data-status')).toContain('Downloaded'), SOON);
    expect((JSON.parse(await files[0].text()) as { displayName: string }).displayName).toBe('Ann');
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).toContain('is deleted'), SOON);
    expect(await kept(ANN)).toEqual({ handle: null, bots: [], replays: [], classes: [] });
    expect(await kept(BOB)).toEqual(BOBS);
    expect(asBob()).toEqual([]);
  }, 30_000);

  it('Save: a new bot does not land in Bob\'s account', async () => {
    await annsPage('#/');
    type('#bot-source', 'function onTick() { /* meant for Ann */ }');
    type('#bot-name', 'Meant for Ann');
    // Bob signs in while the save's first question (Ann's display name) is being answered.
    after = { request: 'GET players', run: bobSignsIn };
    $('#save').click();
    await vi.waitFor(() => expect(text('#save-area')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
    expect(text('#save-area')).toContain(NOT_SENT);
    // The text is still in the editor.
    expect($<HTMLTextAreaElement>('#bot-source').value).toContain('meant for Ann');
  }, 30_000);

  it('the display name: Bob does not get the one Ann chose', async () => {
    await su(`delete from ${SCHEMA}.players`);
    await annsPage('#/');
    type('#bot-name', 'Mine');
    $('#save').click();
    await vi.waitFor(() => $('#display-name'), SOON);
    type('#display-name', 'Ann_Lee');
    bobSignsIn();
    $('#save-display-name').click();
    await vi.waitFor(() => expect(text('#display-name-error') || document.querySelector('#save-area .save-status')?.textContent).toBeTruthy(), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect((await kept(ANN)).handle).toBeNull();
    expect(asBob()).toEqual([]);
    expect(text('#display-name-error')).toContain(NOT_SENT);
  }, 30_000);

  it('Save replay: the replay does not land in Bob\'s account', async () => {
    await annsPage('#/my-bots');
    $('.open-replay').click();
    await vi.waitFor(() => $('#save-replay'), SOON);
    type('#replay-label', 'Meant for Ann');
    bobSignsIn();
    $('#save-replay').click();
    await vi.waitFor(() => expect(text('.replay-save-form .save-status')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
    expect(text('.replay-save-form .save-status')).toContain(NOT_SENT);
  }, 30_000);

  it('Delete all my data: Bob\'s data stays, and so does Ann\'s', async () => {
    await annsPage('#/my-bots');
    bobSignsIn();
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
    expect(text('#data-status')).toBe(NOT_SENT);
    // The page does not ask or try again by itself.
    const before = sent.length;
    await new Promise((r) => setTimeout(r, 1500));
    expect(window.confirm).not.toHaveBeenCalled();
    expect(sent).toHaveLength(before);
  }, 30_000);

  it('the words of a refusal: no reload, unsaved code first, then which account is signed in', async () => {
    const { SESSION_MOVED } = await import('../src/lib/store.ts');
    expect(SESSION_MOVED).toBe(NOT_SENT);
    expect(SESSION_MOVED).not.toMatch(/reload|refresh/i);
    expect(SESSION_MOVED).toMatch(/not sent.*Copy any code you have not saved.*check which account is signed in/);
  });

  it('after a refusal and a reload the page is Bob\'s, and "Delete all my data" names his account before it deletes', async () => {
    await annsPage('#/my-bots');
    const ask = vi.mocked(window.confirm).mockReturnValue(false);
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(1), SOON);
    expect(ask.mock.calls[0][0]).toContain('Delete all the Bot Ladder data of ann@example.com: ');
    bobSignsIn();
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).toBe(NOT_SENT), SOON);
    await open('#/my-bots', sessionOf(BOB));
    await vi.waitFor(() => expect(text('#bots-list')).toContain('Bob bot'), SOON);
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2), SOON);
    expect(ask.mock.calls[1][0]).toContain('Delete all the Bot Ladder data of bob@example.com: ');
    expect(await kept(BOB)).toEqual(BOBS);
  }, 30_000);

  it('a save cut between the bot and its version says that an empty bot is left', async () => {
    await annsPage('#/');
    type('#bot-source', 'function onTick() { /* cut */ }');
    type('#bot-name', 'Cut');
    after = { request: 'POST bots', run: bobSignsIn };
    $('#save').click();
    await vi.waitFor(() => expect(text('#save-area')).not.toBe(''), SOON);
    expect(text('#save-area')).toBe(`${NOT_SENT} Before that, an empty bot named "Cut" was made in My bots. It counts toward your 10 bots, and you can delete it there.`);
    // As it says: hers, with no version, and nothing of it is Bob's.
    expect(await kept(ANN)).toEqual({ ...ANNS, bots: ['Ann bot', 'Cut'] });
    expect(await su(`select 1 from ${SCHEMA}.bot_versions v join ${SCHEMA}.bots b on b.id = v.bot_id where b.name = 'Cut'`)).toEqual([]);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(asBob()).toEqual([]);
  }, 30_000);

  it('Delete all my data: Bob signs in after the question has been read and before the yes is sent', async () => {
    await annsPage('#/my-bots');
    vi.mocked(window.confirm).mockImplementation(() => {
      bobSignsIn();
      return true;
    });
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
  }, 30_000);

  it('Export my data: no file with Bob\'s rows', async () => {
    await annsPage('#/my-bots');
    bobSignsIn();
    $('#export-data').click();
    await vi.waitFor(() => expect(text('#data-status')).not.toBe('Gathering your data...'), SOON);
    expect(await Promise.all(files.map(async (f) => (JSON.parse(await f.text()) as { bots: { name: string }[] }).bots.map((b) => b.name)))).toEqual([]);
    expect(asBob()).toEqual([]);
    expect(text('#data-status')).toContain(NOT_SENT);
  }, 30_000);

  it('Create a class ladder (src/lib/ladder.ts): the class is not Bob\'s', async () => {
    await annsPage('#/classes');
    await vi.waitFor(() => expect(text('#class-list')).not.toBe(''), SOON);
    type('#class-name', 'Period 3');
    bobSignsIn();
    $('#create-class').click();
    await vi.waitFor(() => expect(text('#create-status')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
    expect(text('#create-status')).toContain(NOT_SENT);
  }, 30_000);

  it('the list of classes: its second request, a class\'s join code, does not go out as Bob', async () => {
    await su(`insert into ${SCHEMA}.ladders (kind, name, owner_id, join_code) values ('class', 'Ann class', $1, 'ABCDEFGH')`, [ANN]);
    await annsPage('#/');
    after = { request: 'GET ladders', run: bobSignsIn };
    window.location.hash = '#/classes';
    await vi.waitFor(() => expect(text('#class-list')).toMatch(/could not confirm|not in a class ladder/), SOON);
    expect(after).toBeNull();
    expect(asBob()).toEqual([]);
    expect(text('#class-list')).toContain(NOT_SENT);
  }, 30_000);

  it('a class made while Ann\'s session is late waits for it, and is hers', async () => {
    await annsPage('#/classes');
    await vi.waitFor(() => expect(text('#class-list')).not.toBe(''), SOON);
    type('#class-name', 'Period 4');
    localStorage.removeItem(key);
    $('#create-class').click();
    setTimeout(() => store(sessionOf(ANN)), 150);
    await vi.waitFor(() => expect(text('#create-status')).toContain('Created.'), SOON);
    expect((await kept(ANN)).classes).toEqual(['Period 4']);
  }, 30_000);

  it('after a sign-out the public ladder is read as a visitor', async () => {
    await annsPage('#/ladder');
    await vi.waitFor(() => expect(sent).toContain('POST rpc/public_standings as Ann'), SOON);
    sent = [];
    $('.hw-signin-signout').click();
    await vi.waitFor(() => expect($('#my-bots-link').hidden).toBe(true), SOON);
    await vi.waitFor(() => expect(sent).toContain('POST rpc/public_standings as nobody'), SOON);
    await vi.waitFor(() => expect(text('#other-page')).toContain('No bots'), SOON);
    expect(sent.filter((s) => !s.endsWith(' as nobody'))).toEqual([]);
  }, 30_000);

  it('the last 90 seconds of Ann\'s token: supabase-js refreshes it, Bob signs in meanwhile, and nothing is deleted', async () => {
    await annsPage('#/my-bots');
    store(sessionOf(ANN, 60));
    let refreshes = 0;
    refresh = () => {
      refreshes += 1;
      bobSignsIn();
      return sessionOf(ANN);
    };
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).not.toBe(''), SOON);
    expect(refreshes).toBe(1);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
  }, 30_000);

  it('a stored session that names Ann and holds Bob\'s token is not used', async () => {
    await annsPage('#/my-bots');
    store(sessionOf(ANN, 3600, tokenFor(BOB)));
    $('#delete-all-data').click();
    await vi.waitFor(() => expect(text('#data-status')).not.toBe(''), SOON);
    expect(await kept(BOB)).toEqual(BOBS);
    expect(await kept(ANN)).toEqual(ANNS);
    expect(asBob()).toEqual([]);
  }, 30_000);

  it('Ann is back before the page gives up: the press goes through, in her account', async () => {
    await annsPage('#/my-bots');
    localStorage.removeItem(key);
    $('#export-data').click();
    setTimeout(() => store(sessionOf(ANN)), 150);
    await vi.waitFor(() => expect(text('#data-status')).toContain('Downloaded'), SOON);
    expect((JSON.parse(await files[0].text()) as { bots: { name: string }[] }).bots.map((b) => b.name)).toEqual(['Ann bot']);
    expect(sent.filter((s) => !s.endsWith(' as Ann'))).toEqual([]);
  }, 30_000);

  it('control: a visitor who is not signed in still reads the public ladders', async () => {
    await open('#/ladder', null);
    await vi.waitFor(() => expect(sent).toContain('POST rpc/public_standings as nobody'), SOON);
    await vi.waitFor(() => expect(text('#other-page')).toContain('No bots'), SOON);
    expect(sent.filter((s) => !s.endsWith(' as nobody'))).toEqual([]);
  }, 30_000);
});
