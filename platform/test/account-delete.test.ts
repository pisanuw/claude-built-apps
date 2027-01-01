import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONFIRM_WORD,
  DELETED,
  MAX_BODY_BYTES,
  REAUTH,
  RECENT_SIGN_IN_MS,
  SIGN_IN_CHANGED,
  SIGN_IN_KEPT,
  SIGN_IN_NOT_REMOVED,
  NOT_REACHED_NOTE,
  deletedMessage,
  handleDeleteAccount,
  notReachedNote,
  outsideFailedMessage,
  sessionSignInAt,
  signInKeptMessage,
  signInNotRemovedMessage,
  signedInRecently,
  type DeleteDeps,
} from '../src/account/delete-service.ts';
import { NOT_REACHED_APPS, OUTSIDE_APPS, OUTSIDE_TIMEOUT_MS, type OutsideApp } from '../src/account/outside-apps.ts';

const URL_ = 'https://auth.hintwise.org';
const KEY = 'service-key';
const UID = '0d9c6d0e-3a4b-4c5d-8e9f-0a1b2c3d4e5f';
const NOW = Date.parse('2026-11-11T15:00:00Z');
const APP = 'https://qualified-overtime-checker.hintwise.org';

/** A token whose payload has amr timestamps (seconds); the signature is the Auth server's to check. */
function jwt(amr: unknown, raw = false): string {
  const b64 = (o: unknown) => Buffer.from(raw ? String(o) : JSON.stringify(o)).toString('base64url');
  return `${b64({ alg: 'HS256' })}.${b64(raw ? amr : { sub: UID, amr })}.sig`;
}
const FRESH = jwt([{ method: 'password', timestamp: 1 }, { method: 'otp', timestamp: Math.floor((NOW - 60_000) / 1000) }]);

const FORGET = OUTSIDE_APPS[0].forgetUrl;

interface Call { url: string; method: string; headers: Record<string, string>; body?: string; redirect?: RequestRedirect; signal?: AbortSignal | null }

/**
 * How an outside app answers: a status, a JSON body (200), raw text (200), or a way to fail.
 * 'redirect' answers with a redirect to another address that would say done: real fetch with
 * redirect 'error' rejects with a TypeError, and a fetch that followed it would get the 200.
 */
type Outside = number | Record<string, unknown> | { raw: string } | 'throw' | 'hang' | 'redirect';

function fakeFetch(opts: {
  user?: number | Record<string, unknown>;
  rpc?: number | Record<string, unknown>;
  admin?: number;
  rpcError?: Record<string, unknown>;
  throwOn?: 'user' | 'rpc' | 'admin';
  /** Per forget URL; the default is { forgotten: true, onBoard: true }. */
  outside?: Record<string, Outside>;
  /** Resolves when an outside app's request is waiting ('hang'). */
  onHang?: () => void;
} = {}) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    calls.push({
      url,
      method,
      headers: Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>)),
      body: init.body as string | undefined,
      redirect: init.redirect,
      signal: init.signal,
    });
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
    if (url.endsWith('.hintwise.org/api/forget') || url.includes('/forget')) {
      const o = opts.outside?.[url] ?? { forgotten: true, onBoard: true };
      const signal = init.signal;
      if (signal?.aborted) throw signal.reason;
      if (o === 'throw') throw new TypeError('fetch failed');
      if (o === 'redirect') {
        if (init.redirect === 'error') throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') });
        return json(200, { forgotten: true });
      }
      if (o === 'hang') {
        return new Promise<Response>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason));
          opts.onHang?.();
        });
      }
      if (typeof o === 'number') return json(o, { error: 'x', message: 'no' });
      if ('raw' in o && typeof o.raw === 'string') return new Response(o.raw, { status: 200 });
      return json(200, o);
    }
    if (url.endsWith('/auth/v1/user')) {
      if (opts.throwOn === 'user') throw new Error('network');
      const u = opts.user ?? { id: UID };
      return typeof u === 'number' ? json(u, { msg: 'no' }) : json(200, u);
    }
    if (url.endsWith('/rest/v1/rpc/delete_hintwise_data')) {
      if (opts.throwOn === 'rpc') throw new Error(`db down for ${UID}`);
      if (opts.rpcError) return json(409, opts.rpcError);
      const r = opts.rpc ?? { deleted: { 'platform.profiles': 1, 'app_x.files': 2 }, other_schemas: [] };
      return typeof r === 'number' ? json(r, { message: 'boom' }) : json(200, r);
    }
    if (url.includes('/auth/v1/admin/users/')) {
      if (opts.throwOn === 'admin') throw new Error('network');
      return new Response('{}', { status: opts.admin ?? 200 });
    }
    return json(404, {});
  }) as typeof fetch;
  return { f, calls };
}

function deps(f: typeof fetch, logs: string[] = [], env = { SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY }, more: Partial<DeleteDeps> = {}): DeleteDeps {
  return { env, fetch: f, now: () => NOW, log: (l) => logs.push(l), ...more };
}

const timedOut = () => new DOMException('The operation timed out.', 'TimeoutError');

function req(body: unknown = { confirm: CONFIRM_WORD }, opts: { origin?: string | null; token?: string | null; method?: string; raw?: string } = {}) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.origin !== null) headers.origin = opts.origin ?? APP;
  if (opts.token !== null) headers.authorization = `Bearer ${opts.token ?? FRESH}`;
  const method = opts.method ?? 'POST';
  return new Request(`${URL_}/functions/v1/delete-account`, {
    method,
    headers,
    body: method === 'POST' ? (opts.raw ?? JSON.stringify(body)) : undefined,
  });
}

async function answer(res: Response) {
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, cors: res.headers.get('access-control-allow-origin') };
}

describe('delete-account', () => {
  it('asks the outside apps first, then deletes the HintWise data and the sign-in, and logs counts only', async () => {
    const { f, calls } = fakeFetch();
    const logs: string[] = [];
    const a = await answer(await handleDeleteAccount(req(), deps(f, logs)));
    expect(a).toEqual({ status: 200, body: { status: 'deleted', message: DELETED }, cors: APP });
    expect(calls.map((c) => `${c.method} ${c.url.replace(URL_, '')}`)).toEqual([
      'GET /auth/v1/user',
      `POST ${FORGET}`,
      'POST /rest/v1/rpc/delete_hintwise_data',
      `DELETE /auth/v1/admin/users/${UID}`,
    ]);
    expect(calls[0].headers.authorization).toBe(`Bearer ${FRESH}`);
    // The outside app gets the same session token, and nothing else of the platform's.
    expect(calls[1].headers).toEqual({ authorization: `Bearer ${FRESH}`, 'content-type': 'application/json', accept: 'application/json' });
    expect(JSON.parse(calls[1].body!)).toEqual({ confirm: 'DELETE' });
    expect(calls[1].redirect).toBe('error');
    expect(calls[1].signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(calls[2].body!)).toEqual({ p_uid: UID });
    expect(calls[3].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(logs).toEqual(['delete-account: deleted (3 rows, 1 outside app(s) and the sign-in)']);
    expect(logs.join(' ')).not.toContain(UID);
    expect(logs.join(' ')).not.toContain(FRESH);
  });

  it('goes ahead when an outside app answers that nothing was stored, and logs the same either way', async () => {
    const held: string[] = [];
    await handleDeleteAccount(req(), deps(fakeFetch({ outside: { [FORGET]: { forgotten: true, onBoard: true } } }).f, held));
    const none: string[] = [];
    const { f, calls } = fakeFetch({ outside: { [FORGET]: { forgotten: false, onBoard: false } } });
    const a = await answer(await handleDeleteAccount(req(), deps(f, none)));
    expect(a.body).toEqual({ status: 'deleted', message: DELETED });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
    // Whether the app held anything is the person's business: the log does not say.
    expect(none).toEqual(held);
  });

  it('keeps the account when an outside app fails, and says which app to try again for', async () => {
    for (const [outside, failure, later] of [
      [503, 'HTTP 503', false],
      [401, 'HTTP 401', false],
      [404, 'HTTP 404', false],
      [429, 'HTTP 429', true],
      ['throw', 'network', false],
      ['redirect', 'network', false],
      [{ raw: '<!doctype html><p>Page not found</p>' }, 'bad-answer', false],
      [{ ok: true }, 'bad-answer', false],
      [{ forgotten: 'yes' }, 'bad-answer', false],
      [{ raw: '' }, 'bad-answer', false],
      [{ raw: 'null' }, 'bad-answer', false],
    ] as [Outside, string, boolean][]) {
      const { f, calls } = fakeFetch({ outside: { [FORGET]: outside } });
      const logs: string[] = [];
      const a = await answer(await handleDeleteAccount(req(), deps(f, logs)));
      expect(a).toEqual({ status: 503, body: { status: 'error', message: outsideFailedMessage([OUTSIDE_APPS[0]], later) }, cors: APP });
      expect(calls.map((c) => c.url.replace(URL_, ''))).toEqual(['/auth/v1/user', FORGET]);
      expect(logs).toEqual([`delete-account: 1 of 1 outside app(s) failed (autocomplete-mess ${failure}), account not deleted`]);
    }
    // Only what is certain: the account stays. The app may have removed the data and answered late.
    expect(outsideFailedMessage([OUTSIDE_APPS[0]])).toBe(
      'We could not confirm that your data in Autocomplete Mess was removed, so your account was not deleted. Try again in a minute, or email support@hintwise.org.',
    );
    // A limit that asked to slow down may last the hour.
    expect(outsideFailedMessage([OUTSIDE_APPS[0]], true)).toBe(
      'We could not confirm that your data in Autocomplete Mess was removed, so your account was not deleted. Try again later, or email support@hintwise.org.',
    );
  });

  it('keeps the account when an outside app does not answer in time', async () => {
    const ctrl = new AbortController();
    let waiting!: () => void;
    const hung = new Promise<void>((r) => (waiting = r));
    const { f, calls } = fakeFetch({ outside: { [FORGET]: 'hang' }, onHang: () => waiting() });
    const logs: string[] = [];
    const asked: number[] = [];
    const pending = handleDeleteAccount(req(), deps(f, logs, undefined, { timeoutSignal: (ms) => (asked.push(ms), ctrl.signal) }));
    await hung;
    ctrl.abort(timedOut());
    const a = await answer(await pending);
    expect(asked).toEqual([OUTSIDE_TIMEOUT_MS]);
    expect(a).toMatchObject({ status: 503, body: { status: 'error', message: outsideFailedMessage([OUTSIDE_APPS[0]]) } });
    expect(calls.some((c) => c.url.includes('delete_hintwise_data') || c.method === 'DELETE')).toBe(false);
    expect(logs).toEqual(['delete-account: 1 of 1 outside app(s) failed (autocomplete-mess timeout), account not deleted']);
    // A signal that is already over, as a timeout firing before the request goes out.
    const late: string[] = [];
    const r = await answer(await handleDeleteAccount(req(), deps(fakeFetch().f, late, undefined, { timeoutSignal: () => AbortSignal.abort(timedOut()) })));
    expect(r.status).toBe(503);
    expect(late[0]).toContain('(autocomplete-mess timeout)');
  });

  it('asks every outside app at once, and names only those that failed', async () => {
    const apps: OutsideApp[] = [OUTSIDE_APPS[0], { label: 'photo2pgn', name: 'Photo to PGN', forgetUrl: 'https://photo2pgn.hintwise.org/api/forget' }];
    const { f, calls } = fakeFetch({ outside: { [apps[1].forgetUrl]: 500 } });
    const logs: string[] = [];
    const a = await answer(await handleDeleteAccount(req(), deps(f, logs, undefined, { outsideApps: apps })));
    expect(a.body).toEqual({ status: 'error', message: outsideFailedMessage([apps[1]]) });
    // Autocomplete Mess answered done and has forgotten the person: the message must not say nothing was deleted.
    expect(a.body.message).not.toMatch(/nothing was deleted/i);
    expect(a.body.message).toContain('your account was not deleted');
    expect(calls.filter((c) => c.url.endsWith('/api/forget')).map((c) => c.url)).toEqual(apps.map((x) => x.forgetUrl));
    expect(logs).toEqual(['delete-account: 1 of 2 outside app(s) failed (photo2pgn HTTP 500), account not deleted']);
    const both = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ outside: { [apps[0].forgetUrl]: 'throw', [apps[1].forgetUrl]: 429 } }).f, [], undefined, { outsideApps: apps })));
    expect(both.body.message).toBe('We could not confirm that your data in Autocomplete Mess and Photo to PGN was removed, so your account was not deleted. Try again later, or email support@hintwise.org.');
    // All of them done: the deletion goes on, and the log counts them.
    const ok: string[] = [];
    const done = await answer(await handleDeleteAccount(req(), deps(fakeFetch().f, ok, undefined, { outsideApps: apps })));
    expect(done.body.status).toBe('deleted');
    expect(ok).toEqual(['delete-account: deleted (3 rows, 2 outside app(s) and the sign-in)']);
  });

  it('never sends the token to an address that is not the app\'s own hintwise.org one', async () => {
    const bad: OutsideApp[] = [
      { label: 'autocomplete-mess', name: 'A', forgetUrl: 'http://autocomplete-mess.hintwise.org/api/forget' },
      { label: 'autocomplete-mess', name: 'B', forgetUrl: 'https://autocomplete-mess.hintwise.org.evil.example/api/forget' },
      { label: 'autocomplete-mess', name: 'C', forgetUrl: 'https://paste-md.hintwise.org/api/forget' },
      { label: 'auth', name: 'D', forgetUrl: 'https://auth.hintwise.org/forget' },
      { label: 'autocomplete-mess', name: 'E', forgetUrl: 'https://autocomplete-mess.hintwise.org/api/forget?x=1' },
      { label: 'autocomplete-mess', name: 'F', forgetUrl: 'https://user@autocomplete-mess.hintwise.org/api/forget' },
      // The right shape, but not on the sign-in allow-list: a mistyped or retired name someone could take.
      { label: 'autocomplete-mes', name: 'G', forgetUrl: 'https://autocomplete-mes.hintwise.org/api/forget' },
      { label: '-', name: 'H', forgetUrl: 'https://-.hintwise.org/api/forget' },
    ];
    const { f, calls } = fakeFetch();
    const logs: string[] = [];
    const a = await answer(await handleDeleteAccount(req(), deps(f, logs, undefined, { outsideApps: bad })));
    expect(a.status).toBe(503);
    expect(a.body.message).toContain('your data in A, B, C, D, E, F, G and H was removed');
    expect(calls).toHaveLength(1);
    expect(logs[0]).toContain('8 of 8 outside app(s) failed (autocomplete-mess bad-url,');
  });

  it('asks no outside app when the session is missing, dead or too old', async () => {
    for (const d of [
      fakeFetch({ user: 401 }),
      fakeFetch({ user: { id: 'not-a-uuid' } }),
      fakeFetch({ throwOn: 'user' }),
    ]) {
      await handleDeleteAccount(req(), deps(d.f));
      expect(d.calls.map((c) => c.url)).toEqual([`${URL_}/auth/v1/user`]);
    }
    const old = jwt([{ method: 'otp', timestamp: Math.floor((NOW - RECENT_SIGN_IN_MS - 1000) / 1000) }]);
    const d = fakeFetch();
    await handleDeleteAccount(req(undefined, { token: old }), deps(d.f));
    expect(d.calls.some((c) => c.url === FORGET)).toBe(false);
  });

  it('keeps the sign-in when another app on the project uses it', async () => {
    const { f, calls } = fakeFetch({ rpc: { deleted: { 'platform.profiles': 1 }, other_schemas: ['wcv'] } });
    const logs: string[] = [];
    const a = await answer(await handleDeleteAccount(req(), deps(f, logs)));
    expect(a.body).toEqual({ status: 'data-deleted', message: SIGN_IN_KEPT });
    expect(calls.some((c) => c.url === FORGET)).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(logs[0]).toBe('delete-account: data deleted (1 rows, 1 outside app(s)), sign-in kept (used by 1 other schema(s))');
    expect(logs[0]).not.toContain('wcv');
  });

  it('asks for a fresh sign-in when this session\'s sign-in is too old, and deletes nothing', async () => {
    const old = jwt([{ method: 'oauth', timestamp: Math.floor((NOW - RECENT_SIGN_IN_MS - 1000) / 1000) }]);
    for (const token of [old, 'not-a-jwt', jwt([]), jwt('{bad', true)]) {
      const { f, calls } = fakeFetch();
      const a = await answer(await handleDeleteAccount(req(undefined, { token }), deps(f)));
      expect(a).toMatchObject({ status: 403, body: { status: 'reauth', message: REAUTH } });
      expect(calls).toHaveLength(1);
    }
  });

  it('refuses a token that is not the expected person\'s, and deletes and asks nothing', async () => {
    const other = '1d9c6d0e-3a4b-4c5d-8e9f-0a1b2c3d4e5f';
    // Only a body without the field is an older app copy's: null and '' are not.
    for (const expectedUserId of [other, UID.slice(0, -1), '', null, 7, [UID]]) {
      const { f, calls } = fakeFetch();
      const logs: string[] = [];
      const a = await answer(await handleDeleteAccount(req({ confirm: CONFIRM_WORD, expectedUserId }), deps(f, logs)));
      expect(a).toEqual({ status: 409, body: { status: 'session-changed', message: SIGN_IN_CHANGED }, cors: APP });
      expect(calls.map((c) => c.url)).toEqual([`${URL_}/auth/v1/user`]);
      expect(logs).toEqual(['delete-account: session changed']);
    }
    // Said before "sign in again", which would be advice to the wrong person.
    const old = jwt([{ method: 'otp', timestamp: Math.floor((NOW - RECENT_SIGN_IN_MS - 1000) / 1000) }]);
    const a = await answer(await handleDeleteAccount(req({ confirm: CONFIRM_WORD, expectedUserId: other }, { token: old }), deps(fakeFetch().f)));
    expect(a.body.status).toBe('session-changed');
  });

  it('deletes the expected person, with the same requests and answer as for a body without the field', async () => {
    const run = async (body: unknown) => {
      const { f, calls } = fakeFetch();
      const logs: string[] = [];
      const a = await answer(await handleDeleteAccount(req(body), deps(f, logs)));
      return { a, logs, calls: calls.map((c) => ({ ...c, signal: null })) };
    };
    const named = await run({ confirm: CONFIRM_WORD, expectedUserId: UID });
    expect(named.a.body).toEqual({ status: 'deleted', message: DELETED });
    expect(named.calls).toHaveLength(4);
    expect(named).toEqual(await run({ confirm: CONFIRM_WORD }));
  });

  it('refuses a missing or dead session', async () => {
    let r = await answer(await handleDeleteAccount(req(undefined, { token: null }), deps(fakeFetch().f)));
    expect(r.status).toBe(401);
    r = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ user: 401 }).f)));
    expect(r).toMatchObject({ status: 401, body: { status: 'error' } });
    r = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ user: { id: 'not-a-uuid' } }).f)));
    expect(r.status).toBe(401);
  });

  it('needs the confirm word, exactly', async () => {
    for (const body of [{}, { confirm: 'delete' }, { confirm: true }, null]) {
      const { f, calls } = fakeFetch();
      const r = await answer(await handleDeleteAccount(req(body), deps(f)));
      expect(r.status).toBe(400);
      expect(calls).toHaveLength(0);
    }
    const bad = await answer(await handleDeleteAccount(req(undefined, { raw: '{not json' }), deps(fakeFetch().f)));
    expect(bad.status).toBe(400);
    const big = await answer(await handleDeleteAccount(req(undefined, { raw: JSON.stringify({ confirm: CONFIRM_WORD, pad: 'x'.repeat(MAX_BODY_BYTES) }) }), deps(fakeFetch().f)));
    expect(big.status).toBe(413);
  });

  it('answers only deployed HintWise app pages', async () => {
    for (const origin of [null, 'https://evil.example', 'http://localhost:5173', 'https://auth.hintwise.org', 'https://a.b.hintwise.org']) {
      const { f, calls } = fakeFetch();
      const r = await answer(await handleDeleteAccount(req(undefined, { origin }), deps(f)));
      expect(r.status).toBe(403);
      expect(r.cors).toBeNull();
      expect(calls).toHaveLength(0);
    }
  });

  it('handles the preflight and other methods', async () => {
    const ok = await handleDeleteAccount(req(undefined, { method: 'OPTIONS' }), deps(fakeFetch().f));
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(APP);
    const no = await handleDeleteAccount(req(undefined, { method: 'OPTIONS', origin: 'https://evil.example' }), deps(fakeFetch().f));
    expect(no.status).toBe(403);
    const get = await answer(await handleDeleteAccount(req(undefined, { method: 'GET' }), deps(fakeFetch().f)));
    expect(get.status).toBe(405);
  });

  it('says so when it is not configured', async () => {
    const logs: string[] = [];
    const r = await answer(await handleDeleteAccount(req(), deps(fakeFetch().f, logs, { SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' })));
    expect(r.status).toBe(500);
    expect(logs).toEqual(['delete-account: not configured']);
  });

  it('reports a failed database step without the user id in the log', async () => {
    const logs: string[] = [];
    const r = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ throwOn: 'rpc' }).f, logs)));
    expect(r.status).toBe(500);
    expect(logs).toEqual(['delete-account: failed (network)']);
    const logs2: string[] = [];
    const r2 = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ rpc: 500 }).f, logs2)));
    expect(r2.status).toBe(500);
    expect(logs2).toEqual(['delete-account: failed (500)']);
    const logs3: string[] = [];
    const { f: f3, calls: calls3 } = fakeFetch({ rpcError: { code: '23503', details: `Key (id)=(${UID}) is still referenced from table "x"` } });
    const r3 = await answer(await handleDeleteAccount(req(), deps(f3, logs3)));
    expect(r3.status).toBe(500);
    expect(logs3).toEqual(['delete-account: failed (23503)']);
    expect(calls3.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('says the data is gone when only the sign-in removal fails; a 404 there counts as removed', async () => {
    const logs: string[] = [];
    const r = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ admin: 500 }).f, logs)));
    expect(r.status).toBe(500);
    expect(r.body.message).toBe(SIGN_IN_NOT_REMOVED);
    expect(logs).toEqual(['delete-account: data deleted (3 rows, 1 outside app(s)), auth delete failed HTTP 500']);
    const gone = await answer(await handleDeleteAccount(req(), deps(fakeFetch({ admin: 404 }).f)));
    expect(gone.body).toEqual({ status: 'deleted', message: DELETED });
  });

  it('sends a sb_secret_ key in apikey only', async () => {
    const { f, calls } = fakeFetch();
    await handleDeleteAccount(req(), deps(f, [], { SUPABASE_URL: `${URL_}/`, SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x' }));
    const del = calls.find((c) => c.method === 'DELETE')!;
    expect(del.headers.apikey).toBe('sb_secret_x');
    expect(del.headers.authorization).toBeUndefined();
  });
});

describe('the messages say no more than is done', () => {
  it('names every app that deletion does not reach yet', () => {
    expect(NOT_REACHED_APPS.map((a) => a.name)).toEqual(['UpvoteMe', 'PasteMD', 'YPai', 'Chess TD', 'MeetMe']);
    expect(NOT_REACHED_NOTE).toBe('It does not reach UpvoteMe, PasteMD, YPai, Chess TD or MeetMe: delete what you made there first.');
    expect(DELETED).toBe(
      'Your account is deleted, and so is your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe. ' +
        'If you used any of them, delete what you made there, or email support@hintwise.org.',
    );
    expect(SIGN_IN_KEPT).toBe(
      'Your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe is deleted. Your sign-in is also used by another app on this service, so it was kept. ' +
        'To remove it, or your data in UpvoteMe, PasteMD, YPai, Chess TD and MeetMe, email support@hintwise.org from this address.',
    );
    expect(SIGN_IN_NOT_REMOVED).toBe(
      'Your data in every HintWise app but UpvoteMe, PasteMD, YPai, Chess TD and MeetMe is deleted, but your sign-in could not be removed. Try again, or email support@hintwise.org.',
    );
  });
  it('says "every HintWise app" plainly once every app is reached', () => {
    expect(deletedMessage([])).toBe('Your account is deleted, and so is your data in every HintWise app.');
    expect(notReachedNote([])).toBe('');
    expect(notReachedNote([{ label: 'paste-md', name: 'PasteMD' }])).toBe('It does not reach PasteMD: delete what you made there first.');
    expect(deletedMessage([{ label: 'paste-md', name: 'PasteMD' }])).toBe(
      'Your account is deleted, and so is your data in every HintWise app but PasteMD. If you used it, delete what you made there, or email support@hintwise.org.',
    );
    expect(signInKeptMessage([])).toBe(
      'Your data in every HintWise app is deleted. Your sign-in is also used by another app on this service, so it was kept. To remove it too, email support@hintwise.org from this address.',
    );
    expect(signInNotRemovedMessage([])).toBe('Your data in every HintWise app is deleted, but your sign-in could not be removed. Try again, or email support@hintwise.org.');
  });
  it('matches the app template, which shows the same words', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const template = fs.readFileSync(path.join(here, '..', 'templates', 'app', 'src', 'lib', 'account.ts'), 'utf8');
    expect(template).toContain(`export const DELETED_MESSAGE =\n  '${DELETED}';`);
    expect(template).toContain(`export const SIGN_IN_CHANGED = '${SIGN_IN_CHANGED}';`);
    // Said before deleting, in the control's description, while the advice can still be followed.
    expect(template).toContain(`    '${NOT_REACHED_NOTE} ' +\n`);
  });
});

describe('signedInRecently and sessionSignInAt', () => {
  it('accepts the last 15 minutes and a small clock skew only', () => {
    expect(signedInRecently(NOW - RECENT_SIGN_IN_MS, NOW)).toBe(true);
    expect(signedInRecently(NOW - RECENT_SIGN_IN_MS - 1, NOW)).toBe(false);
    expect(signedInRecently(NOW + 30_000, NOW)).toBe(true);
    expect(signedInRecently(NOW + 120_000, NOW)).toBe(false);
    expect(signedInRecently(null, NOW)).toBe(false);
    expect(signedInRecently(NaN, NOW)).toBe(false);
  });
  it('reads the newest amr timestamp of the token', () => {
    expect(sessionSignInAt(jwt([{ timestamp: 100 }, { timestamp: 300 }, { timestamp: 'x' }, null]))).toBe(300_000);
    expect(sessionSignInAt(jwt([{ method: 'otp' }]))).toBeNull();
    expect(sessionSignInAt(jwt('null', true))).toBeNull();
    expect(sessionSignInAt('onlyone')).toBeNull();
  });
});

describe('0004_account_deletion.sql', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sql = fs.readFileSync(path.join(here, '..', 'supabase', 'shared', '0004_account_deletion.sql'), 'utf8').replace(/--.*$/gm, '');
  it('is service-role only, with a pinned search_path and bound user ids', () => {
    expect(sql).toContain('revoke all on function platform.delete_hintwise_data(uuid) from public, anon, authenticated;');
    expect(sql).toContain('grant execute on function platform.delete_hintwise_data(uuid) to service_role;');
    expect((sql.match(/security definer set search_path = ''/g) ?? []).length).toBe(2);
    expect(sql).not.toMatch(/\|\|\s*p_uid/);
    expect((sql.match(/using p_uid/g) ?? []).length).toBe(4);
  });
  it('names the RPC the function calls', () => {
    expect(sql).toContain('create or replace function platform.delete_hintwise_data(p_uid uuid)');
  });
});

describe('0005_account_auto_references.sql', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const sql = fs.readFileSync(path.join(here, '..', 'supabase', 'shared', '0005_account_auto_references.sql'), 'utf8').replace(/--.*$/gm, '');
  it('leaves rows another app makes for every sign-in out of the "used elsewhere" check', () => {
    expect(sql).toContain("('public', 'profiles',");
    expect(sql).toContain('from platform.account_auto_references ar');
    expect(sql).toContain('where not x.hintwise');
  });
  it('keeps delete_hintwise_data service-role only', () => {
    expect(sql).toContain('revoke all on function platform.delete_hintwise_data(uuid) from public, anon, authenticated;');
    expect(sql).toContain('grant execute on function platform.delete_hintwise_data(uuid) to service_role;');
    expect(sql).toContain("security definer set search_path = ''");
    expect(sql).toContain('revoke all on table platform.account_auto_references from public, anon, authenticated;');
  });
});
