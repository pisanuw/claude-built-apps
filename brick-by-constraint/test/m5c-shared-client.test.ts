// @vitest-environment node
/**
 * A change of person over the page's one sign-in client: a call made for one person is never sent with another's
 * token. Two layers hold it: `waitForSession` checks the session before each call, and the person's own client
 * (`pinnedClient`) checks it again as each request is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_MOVED, SessionMoved } from '../src/lib/models';
import { pinnedClient, type SessionNow } from '../src/lib/person-client';
import { A, B, fieldsOf, sharedWorld, until, URL_, type SharedWorld } from './shared-client';

describe('the repositories of src/main.ts over one shared client', () => {
  let w: SharedWorld;
  beforeEach(async () => {
    w = await sharedWorld();
  }, 30_000);
  afterEach(async () => {
    vi.restoreAllMocks();
    await w.close();
  });
  const asB = () => w.sent.filter((s) => !s.endsWith(' as A'));

  it('control: the same person all along saves into their own account', async () => {
    await w.signIn(A);
    await w.repos.repoFor(A).create(fieldsOf(0, 'Ann one'));
    expect(await w.names(A)).toEqual(['Ann one']);
    expect(await w.names(B)).toEqual([]);
  });

  it('P1: a repository that already saw A\'s session does not send its next write once the client holds B', async () => {
    await w.signIn(A);
    const repo = w.repos.repoFor(A);
    await repo.list();
    await w.changeTo(B);
    await expect(repo.create(fieldsOf(0, 'Meant for Ann'))).rejects.toBeInstanceOf(SessionMoved);
    expect(await w.names(B)).toEqual([]);
    expect(asB()).toEqual([]);
    // A is back: the same repository goes on, into A's account.
    await w.changeTo(A);
    await repo.create(fieldsOf(0, 'Ann again'));
    expect(await w.names(A)).toEqual(['Ann again']);
    expect(await w.names(B)).toEqual([]);
  }, 15_000);

  it('P2: a first call made for A while the client already holds B is not sent', async () => {
    await w.signIn(B);
    await expect(w.repos.repoFor(A).create(fieldsOf(1, 'Meant for Ann'))).rejects.toBeInstanceOf(SessionMoved);
    expect(await w.names(B)).toEqual([]);
    expect(w.sent).toEqual([]);
  }, 15_000);

  it('P3: "Delete all my data" made for A leaves B\'s models when the client holds B', async () => {
    await w.seed(B, fieldsOf(2, 'Bob keeps this'));
    await w.signIn(A);
    const repo = w.repos.repoFor(A);
    await repo.list();
    await w.changeTo(B);
    await expect(repo.deleteMyData()).rejects.toBeInstanceOf(SessionMoved);
    expect(await w.names(B)).toEqual(['Bob keeps this']);
    expect(asB()).toEqual([]);
  }, 15_000);

  it('P4: "Export my data" made for A does not read B\'s models when the client holds B', async () => {
    await w.seed(B, fieldsOf(2, 'Bob private'));
    await w.signIn(A);
    const repo = w.repos.repoFor(A);
    await repo.list();
    await w.changeTo(B);
    await expect(repo.personData()).rejects.toBeInstanceOf(SessionMoved);
    expect(asB()).toEqual([]);
  }, 15_000);

  it('the admin calls made for A are not sent once the client holds B', async () => {
    await w.signIn(A);
    const admin = w.repos.adminFor(A);
    expect(await admin.isAdmin()).toBe(false);
    await w.changeTo(B);
    await expect(admin.unblock(A)).rejects.toBeInstanceOf(SessionMoved);
    expect(asB()).toEqual([]);
  }, 15_000);

  it('the session changes between a call\'s two requests: the second is not sent and not tried again, and the call fails', async () => {
    await w.signIn(A);
    const first = w.hold('GET models');
    const list = w.repos.repoFor(A).list();
    const refused = expect(list).rejects.toBeInstanceOf(SessionMoved);
    await first.reached;
    await w.changeTo(B);
    const reads = vi.spyOn(w.shared.auth, 'getSession');
    first.release();
    await refused;
    // supabase-js tries a failed read three more times, each asking for the session; a refusal asks once.
    expect(reads).toHaveBeenCalledTimes(1);
    expect(w.sent).toEqual(['GET models as A']);
  }, 15_000);

  it('the session changes between the check and the send: the write is not sent', async () => {
    await w.signIn(A);
    const repo = w.repos.repoFor(A);
    await repo.list();
    const real = w.shared.auth.getSession.bind(w.shared.auth);
    vi.spyOn(w.shared.auth, 'getSession').mockImplementationOnce(async () => {
      const seen = await real();
      await w.changeTo(B);
      return seen;
    });
    await expect(repo.create(fieldsOf(0, 'Meant for Ann'))).rejects.toMatchObject({ name: 'SessionMoved', code: 'failed', message: SESSION_MOVED });
    expect(await w.names(B)).toEqual([]);
    expect(asB()).toEqual([]);
  }, 15_000);

  it('a call made just before the person\'s session reaches this tab\'s client waits for it, on a later call too', async () => {
    const repo = w.repos.repoFor(A);
    const early = repo.create(fieldsOf(0, 'First'));
    await w.signIn(A);
    await early;
    await w.signOut();
    const reads = vi.spyOn(w.shared.auth, 'getSession');
    const again = repo.create(fieldsOf(0, 'Second'));
    again.catch(() => undefined);
    // The later call has found nobody's session, and asks again.
    await until(() => reads.mock.calls.length >= 2);
    await w.signIn(A);
    await again;
    expect(await w.names(A)).toEqual(['First', 'Second']);
  }, 15_000);
});

describe('pinnedClient', () => {
  let now: SessionNow | null;
  let read: () => Promise<SessionNow | null>;
  let sent: (string | null)[];
  /** How many times the client has asked for the session. */
  let reads: number;
  const answer = (async (_: RequestInfo | URL, init?: RequestInit) => {
    sent.push(new Headers(init?.headers).get('authorization'));
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  beforeEach(() => {
    now = { userId: A, token: 'token-a' };
    read = async () => now;
    sent = [];
    reads = 0;
  });

  it('sends the person\'s token as it is at each request, nothing while the session is not theirs, and again once it is', async () => {
    const client = pinnedClient(URL_, 'anon-key', A, () => {
      reads += 1;
      return read();
    }, answer);
    expect((await client.from('models').select('id')).error).toBeNull();
    now = { userId: A, token: 'token-a-2' };
    expect((await client.from('models').select('id')).error).toBeNull();
    expect(sent).toEqual(['Bearer token-a', 'Bearer token-a-2']);
    for (const other of [{ userId: B, token: 'token-b' }, null]) {
      now = other;
      const calls = [() => client.from('models').select('id'), () => client.from('models').select('id').maybeSingle(), () => client.from('models').delete().eq('id', 'x'), () => client.rpc('delete_my_data')];
      for (const call of calls) {
        reads = 0;
        const r = await call();
        // Asked once: a refusal is not tried again, as supabase-js tries other failed reads (four times in all).
        expect(reads).toBe(1);
        expect(r.data).toBeNull();
        expect(r.error?.message).toContain(SESSION_MOVED);
      }
    }
    // A session that cannot be read is nobody's.
    read = () => Promise.reject(new Error('no storage'));
    expect((await client.rpc('delete_my_data')).error?.message).toContain(SESSION_MOVED);
    expect(sent).toHaveLength(2);
    read = async () => now;
    now = { userId: A, token: 'token-a-3' };
    expect((await client.rpc('touch_visit')).error).toBeNull();
    expect(sent).toEqual(['Bearer token-a', 'Bearer token-a-2', 'Bearer token-a-3']);
  }, 20_000);
});
