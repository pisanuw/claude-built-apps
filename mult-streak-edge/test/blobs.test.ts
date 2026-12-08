import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { digestText, DIGEST_EVERY_MS, type Emailer } from '../src/email.js';
import type { Activity } from '../src/store.js';
import {
  activityKey,
  BlobsActivityStore,
  DIGEST_KEY,
  digestSlot,
  LIMITS,
  MINUTE,
  PAUSE_MS,
  planStore,
  runDigest,
  SETTLE_MS,
  type BlobStore,
} from '../src/blobs.js';
import { FakeBlobs, id, tick } from './fake-blobs.js';

/** A slot boundary (12:00 UTC), as a scheduled run's quarter hour starts. */
const T0 = Date.UTC(2026, 11, 7, 12, 0, 0);
const IDLE = 5 * MINUTE;
const QUARTER = DIGEST_EVERY_MS;

function recorder() {
  const sends: { subject: string; text: string }[] = [];
  const emailer: Emailer = {
    enabled: true,
    async send(subject, text) {
      sends.push({ subject, text });
    },
  };
  return { emailer, sends };
}

/** An emailer whose sends wait until the test answers them. */
function held() {
  const sends: { subject: string; text: string; done: () => void; fail: () => void }[] = [];
  const emailer: Emailer = {
    enabled: true,
    send: (subject, text) =>
      new Promise<void>((resolve, reject) => sends.push({ subject, text, done: resolve, fail: () => reject(new Error('down')) })),
  };
  return { emailer, sends };
}

async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 1000 && !cond(); i++) await tick();
  expect(cond()).toBe(true);
}

const run = (blobs: BlobStore, emailer: Emailer, now: number, extra: Partial<Parameters<typeof runDigest>[0]> = {}) =>
  runDigest({ blobs, emailer, idleMs: IDLE, now, ...extra });

function cookieFrom(res: request.Response): string {
  const set = res.headers['set-cookie'];
  const arr = Array.isArray(set) ? set : [set];
  return arr.map((c: string) => c.split(';')[0]).join('; ');
}

describe('the request path (api.mjs)', () => {
  function edgeApp(blobs: FakeBlobs | null, now = () => T0 + 1234) {
    const store = new BlobsActivityStore(blobs ? () => blobs : null);
    const send = vi.fn(async () => {});
    const app = createApp({ store, emailer: { enabled: blobs !== null, send }, cookieSecret: 's', rng: () => 0, now });
    return { app, store, send };
  }

  it('an answer is one write of one key; a page load or a mode change writes nothing; a request never sends', async () => {
    const blobs = new FakeBlobs();
    const { app, store, send } = edgeApp(blobs);
    const first = await request(app).get('/api/state');
    await store.settle();
    expect(blobs.ops).toEqual([]);
    const cookie = cookieFrom(first);
    // (Back to the same mode: with rng 0 the factor generator never finds its number.)
    const mode = await request(app).post('/api/mode').set('Cookie', cookie).send({ mode: 'mult' });
    expect(mode.status).toBe(200);
    await store.settle();
    expect(blobs.ops).toEqual([]);
    const ans = await request(app).post('/api/answer').set('Cookie', cookieFrom(mode)).send({ answer: '1' });
    expect(ans.body.outcome).toBe('wrong');
    await store.settle();
    expect(blobs.ops).toHaveLength(1);
    const [key] = blobs.activity();
    expect(blobs.ops[0]).toBe(`set ${key}`);
    expect(key).toMatch(/^a\/\d{10}\/[0-9a-f-]{36}$/);
    expect(JSON.parse(blobs.data.get(key)!.value)).toEqual({ lastActivity: T0 + 1234, streak: 0 });
    expect(send).not.toHaveBeenCalled();
    expect((await request(app).get('/api/health')).body.email).toBe(true);
  });

  it('the work of an answer does not grow with the store: one write with 10,000 players held', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 10_000; i++) blobs.answer(id(i), 1, T0 - (i % 60) * MINUTE);
    const store = new BlobsActivityStore(() => blobs);
    store.touch(id(1), 2, T0, true);
    await store.settle();
    expect(blobs.ops).toEqual([`set ${activityKey(id(1), T0)}`]);
  });

  it('with no store (email off) nothing is recorded, and health says email is off', async () => {
    const { app, store } = edgeApp(null);
    const first = await request(app).get('/api/state');
    await request(app).post('/api/answer').set('Cookie', cookieFrom(first)).send({ answer: '100' });
    await store.settle();
    expect((await request(app).get('/api/health')).body.email).toBe(false);
    expect(store.all()).toEqual([]);
  });

  it('a write that fails is one log line by kind, and the instance records nothing for a minute', async () => {
    const blobs = new FakeBlobs();
    blobs.failSet = () => true;
    const lines: string[] = [];
    let now = T0;
    const store = new BlobsActivityStore(() => blobs, { log: (m) => lines.push(m), clock: () => now });
    const app = createApp({ store, emailer: { enabled: true, send: async () => {} }, cookieSecret: 's', rng: () => 0, now: () => now });
    const first = await request(app).get('/api/state');
    const ans = await request(app).post('/api/answer').set('Cookie', cookieFrom(first)).send({ answer: '100' });
    await store.settle();
    expect(ans.status).toBe(200);
    expect(ans.body.outcome).toBe('correct');
    expect(lines).toEqual(['an answer was not recorded (Error); answers are not recorded for 60 s']);
    expect(blobs.ops).toHaveLength(1);
    // In the pause: no write, no wait, no line.
    for (let i = 0; i < 5; i++) {
      now += 10_000;
      store.touch(id(i), i, now, true);
      await store.settle();
    }
    expect(blobs.ops).toHaveLength(1);
    expect(lines).toHaveLength(1);
    // After it: the next answer is written again.
    now = T0 + PAUSE_MS;
    blobs.failSet = () => false;
    store.touch(id(9), 1, now, true);
    await store.settle();
    expect(blobs.ops).toHaveLength(2);
    expect(blobs.activity()).toEqual([activityKey(id(9), now)]);
    // A store that cannot even be opened is the same line; a log that throws changes nothing.
    const broken = new BlobsActivityStore(
      () => {
        throw new TypeError('no context');
      },
      {
        log: () => {
          throw new Error('log down');
        },
      },
    );
    broken.touch(id(1), 1, T0, true);
    await expect(broken.settle()).resolves.toBeUndefined();
  });

  it('a request waits for its write at most SETTLE_MS (half a second), then the instance pauses with one line', async () => {
    expect(SETTLE_MS).toBe(500);
    let calls = 0;
    const hang = {
      setJSON: () => {
        calls++;
        return new Promise(() => {});
      },
    } as unknown as BlobStore;
    const lines: string[] = [];
    const store = new BlobsActivityStore(() => hang, { settleMs: 20, log: (m) => lines.push(m) });
    store.touch(id(1), 1, T0, true);
    const started = Date.now();
    await store.settle();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(lines).toEqual(['an answer was not recorded (no answer from the store in time); answers are not recorded for 60 s']);
    store.touch(id(2), 1, T0, true);
    await store.settle();
    expect(calls).toBe(1);
  });

  it('records only answers, by an id the game made, at a real time', async () => {
    const blobs = new FakeBlobs();
    const store = new BlobsActivityStore(() => blobs);
    store.touch(id(1), 1, T0);
    store.touch(id(1), 1, T0, false);
    store.touch('a/../b', 1, T0, true);
    store.touch('', 1, T0, true);
    store.touch(id(2), 1, Number.NaN, true);
    await store.settle();
    expect(blobs.ops).toEqual([]);
    // The rest of the interface is the digest's: empty here.
    expect(store.idleUnnotified()).toEqual([]);
    expect(store.lastDigestAt()).toBeNull();
    store.markEmailed();
    store.setLastDigestAt();
    store.flush();
    expect(store.all()).toEqual([]);
  });
});

describe('activityKey and digestSlot', () => {
  it('lists the newest minute first, and the same minute is the same key', () => {
    const older = activityKey(id(1), T0);
    const newer = activityKey(id(1), T0 + MINUTE);
    expect([older, newer].sort()).toEqual([newer, older]);
    expect(activityKey(id(1), T0 + 59_999)).toBe(older);
  });

  it('a slot is the quarter hour of the schedule', () => {
    expect(digestSlot(T0)).toBe(T0);
    expect(digestSlot(T0 + QUARTER - 1)).toBe(T0);
    expect(digestSlot(T0 + QUARTER + 70_000)).toBe(T0 + QUARTER);
  });
});

describe('runDigest (digest.mjs, every 15 minutes)', () => {
  it('1,000 idle answered players give one email in 15 minutes, in the hub digest\'s words', async () => {
    const blobs = new FakeBlobs();
    const players: Activity[] = [];
    for (let i = 0; i < 1000; i++) {
      const at = T0 + (i % 60) * 1000 + i;
      blobs.answer(id(i), i % 12, at);
      players.push({ id: id(i), lastActivity: at, streak: i % 12, emailed: false, answered: true });
    }
    const { emailer, sends } = recorder();
    // A run every minute for 20 minutes, two at once each time (Netlify may start one twice; "Run now").
    for (let m = 0; m <= 20; m++) await Promise.all([run(blobs, emailer, T0 + m * MINUTE), run(blobs, emailer, T0 + m * MINUTE + 500)]);
    expect(sends).toHaveLength(1);
    const at = T0 + 6 * MINUTE;
    // The lines: the longest idle to the minute (all 1,000 stopped in the same one: the first 20 by key), each exact.
    const lines20 = players.slice(0, 20).sort((a, b) => a.lastActivity - b.lastActivity);
    expect(sends[0]).toEqual(digestText([...lines20, ...players.slice(20)], at));
    expect(sends[0].subject).toBe('1000 players stopped playing');
    const lines = sends[0].text.split('\n');
    expect(lines).toHaveLength(2 + 20 + 1);
    expect(lines.at(-1)).toBe('and 980 more');
    expect(blobs.activity()).toEqual([]);
    expect(blobs.record()).toEqual({ lastDigestAt: T0, sentThrough: Math.floor(T0 / MINUTE) });
  });

  it('two overlapping runs send one digest', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 3; i++) blobs.answer(id(i), i, T0);
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    const now = T0 + 10 * MINUTE;
    const counts = await Promise.all([run(blobs, emailer, now, { log: (m) => lines.push(m) }), run(blobs, emailer, now + 3000, { log: (m) => lines.push(m) })]);
    expect(sends).toHaveLength(1);
    expect(counts.sort()).toEqual([0, 3]);
    expect(lines).toEqual(['idle digest: another run sent this one']);
    expect(blobs.activity()).toEqual([]);
  });

  it('a run that starts while another waits on the provider sends nothing', async () => {
    const blobs = new FakeBlobs();
    blobs.answer(id(1), 4, T0);
    const { emailer, sends } = held();
    const first = run(blobs, emailer, T0 + 10 * MINUTE);
    await until(() => sends.length === 1);
    expect(await run(blobs, emailer, T0 + 11 * MINUTE)).toBe(0);
    sends[0].done();
    expect(await first).toBe(1);
    expect(sends).toHaveLength(1);
  });

  it('a failed send keeps its players for the next digest, in the next slot', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 3; i++) blobs.answer(id(i), i, T0);
    const { emailer, sends } = held();
    const lines: string[] = [];
    const first = run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) });
    await until(() => sends.length === 1);
    sends[0].fail();
    expect(await first).toBe(0);
    expect(lines).toEqual(['idle digest of 3 player(s) failed: Error: down']);
    expect(blobs.activity()).toHaveLength(3);
    expect(blobs.record()).toEqual({ lastDigestAt: T0, sentThrough: null });
    blobs.answer(id(9), 7, T0 + MINUTE);
    for (let m = 11; m < 15; m++) expect(await run(blobs, emailer, T0 + m * MINUTE), `minute ${m}`).toBe(0);
    expect(sends).toHaveLength(1);
    const next = run(blobs, emailer, T0 + 15 * MINUTE);
    await until(() => sends.length === 2);
    expect(sends[1].subject).toBe('4 players stopped playing');
    sends[1].done();
    expect(await next).toBe(4);
    expect(blobs.activity()).toEqual([]);
  });

  it('a claim the store refuses sends nothing, keeps its players, and logs no message of the store\'s', async () => {
    const blobs = new FakeBlobs();
    blobs.answer(id(1), 1, T0);
    blobs.failSet = (key) => key === DIGEST_KEY;
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(0);
    expect(sends).toEqual([]);
    expect(lines).toEqual(['idle digest of 1 player(s) failed: Error: the digest record was not written (Error)']);
    expect(lines.join()).not.toContain('secret-path');
    blobs.failSet = () => false;
    expect(await run(blobs, emailer, T0 + 11 * MINUTE)).toBe(1);
  });

  it('a player who answers again while the digest is sent stays for the next one', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 3, T0);
    blobs.answer('Q', 1, T0);
    const { emailer, sends } = held();
    const now = T0 + 6 * MINUTE;
    const p = run(blobs, emailer, now);
    await until(() => sends.length === 1);
    blobs.answer('P', 4, now + 1000);
    sends[0].done();
    expect(await p).toBe(2);
    expect(blobs.activity()).toEqual([activityKey('P', now + 1000)]);
    const next = run(blobs, emailer, now + QUARTER);
    await until(() => sends.length === 2);
    expect(sends[1].text).toContain('Anonymous player P: their streak when they stopped was 4');
    sends[1].done();
    expect(await next).toBe(1);
  });

  it('a sent player whose key could not be deleted is in no later digest', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 3; i++) blobs.answer(id(i), i, T0);
    blobs.failDelete = () => true;
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(3);
    expect(lines).toEqual(['idle digest: 3 key(s) not deleted; the next run goes on']);
    expect(blobs.activity()).toHaveLength(3);
    blobs.failDelete = () => false;
    blobs.answer(id(5), 1, T0 + 12 * MINUTE);
    expect(await run(blobs, emailer, T0 + 25 * MINUTE)).toBe(1);
    expect(sends.map((s) => s.subject)).toEqual(['3 players stopped playing', '1 player stopped playing']);
    expect(blobs.activity()).toEqual([]);
  });

  it('when the record after the send is not written, the sent keys are deleted first and keep the players out', async () => {
    const blobs = new FakeBlobs();
    blobs.answer(id(1), 1, T0);
    for (let i = 0; i < 5; i++) blobs.answer(id(2), 1, T0 - (i + 1) * MINUTE);
    let sets = 0;
    blobs.failSet = (key) => key === DIGEST_KEY && ++sets === 2;
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(2);
    expect(lines).toEqual(['idle digest: the record after the send was not written (Error)']);
    const deletes = blobs.ops.filter((o) => o.startsWith('delete'));
    expect(deletes.slice(0, 2).sort()).toEqual([`delete ${activityKey(id(1), T0)}`, `delete ${activityKey(id(2), T0 - MINUTE)}`].sort());
    expect(blobs.activity()).toEqual([]);
    expect(await run(blobs, emailer, T0 + 25 * MINUTE)).toBe(0);
    expect(sends).toHaveLength(1);
  });

  it('only the newest key of a player counts; the older ones are deleted', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    blobs.answer('P', 2, T0 + MINUTE);
    blobs.answer('P', 3, T0 + 2 * MINUTE + 10);
    const { emailer, sends } = recorder();
    // Idle from the first key, but not from the newest: no digest yet; the two older keys go.
    expect(await run(blobs, emailer, T0 + 6 * MINUTE)).toBe(0);
    expect(blobs.activity()).toEqual([activityKey('P', T0 + 2 * MINUTE)]);
    expect(await run(blobs, emailer, T0 + 8 * MINUTE)).toBe(1);
    expect(sends[0].text).toContain('their streak when they stopped was 3; idle for about 6 minute(s)');
  });

  it('a player is idle only when the newest key is idleMs old for sure', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    const { emailer } = recorder();
    // At T0+5min the key's minute may have been written at T0+59s: not idle for sure.
    expect(await run(blobs, emailer, T0 + 5 * MINUTE + 59_000)).toBe(0);
    expect(await run(blobs, emailer, T0 + 6 * MINUTE)).toBe(1);
  });

  it('at most one digest per slot, whenever in its slot a run starts: a late run does not make the next one wait', async () => {
    const blobs = new FakeBlobs();
    const { emailer, sends } = recorder();
    // The review's row (minutes:seconds after 12:00): 16:10, 30:03, 45:03, 61:05, 76:01, 90:02, 105:02.
    const starts = [16 * 60 + 10, 30 * 60 + 3, 45 * 60 + 3, 61 * 60 + 5, 76 * 60 + 1, 90 * 60 + 2, 105 * 60 + 2].map((s) => T0 + s * 1000);
    const counts: number[] = [];
    for (const [i, at] of starts.entries()) {
      blobs.answer(id(i), 1, at - 7 * MINUTE);
      // Idle only by the manual run below, which is in the same slot and sends nothing: it waits for the next slot.
      blobs.answer(id(100 + i), 1, at - 4 * MINUTE);
      counts.push(await run(blobs, emailer, at));
      expect(await run(blobs, emailer, at + 5 * MINUTE)).toBe(0);
    }
    expect(counts).toEqual([1, 2, 2, 2, 2, 2, 2]);
    expect(sends).toHaveLength(7);
  });

  it('a player past the day is dropped, never sent', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('OLD', 1, T0 - 25 * 60 * MINUTE);
    const { emailer, sends } = recorder();
    expect(await run(blobs, emailer, T0)).toBe(0);
    expect(sends).toEqual([]);
    expect(blobs.activity()).toEqual([]);
  });

  it('keeps at most 10,000 players: the longest idle go first', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 50; i++) blobs.answer(id(i), 1, T0 - 20 * MINUTE);
    for (let i = 50; i < 10_050; i++) blobs.answer(id(i), 2, T0 - 10 * MINUTE + (i % 50));
    const { emailer, sends } = recorder();
    expect(await run(blobs, emailer, T0)).toBe(10_000);
    expect(sends[0].subject).toBe('10000 players stopped playing');
    expect(sends[0].text).not.toContain(new Date(T0 - 20 * MINUTE).toISOString());
    expect(sends[0].text.split('\n').at(-1)).toBe('and 9980 more');
    expect(blobs.activity()).toEqual([]);
    expect(await run(blobs, emailer, T0 + QUARTER)).toBe(0);
    expect(sends).toHaveLength(1);
  });

  it('a listing past its pages is logged; the players past it are dropped unsent, and none is sent twice', async () => {
    const blobs = new FakeBlobs();
    blobs.pageSize = 10;
    for (let i = 0; i < 30; i++) blobs.answer(id(i), 1, T0 - (30 + i) * MINUTE);
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    const limits = { listPages: 2 };
    expect(await run(blobs, emailer, T0, { limits, log: (m) => lines.push(m) })).toBe(20);
    expect(lines).toEqual(['idle digest: the listing stopped at 20 keys; players past them, the longest idle, are dropped unsent']);
    expect(blobs.record()).toEqual({ lastDigestAt: T0, sentThrough: Math.floor(T0 / MINUTE) - 6 });
    expect(blobs.activity()).toHaveLength(10);
    expect(await run(blobs, emailer, T0 + QUARTER, { limits })).toBe(0);
    expect(blobs.activity()).toEqual([]);
    expect(sends.map((s) => s.subject)).toEqual(['20 players stopped playing']);
  });

  it('nothing idle: one read of the record, the listing, no claim and no email', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    const { emailer, sends } = recorder();
    expect(await run(blobs, emailer, T0 + 2 * MINUTE)).toBe(0);
    expect(blobs.ops).toEqual([`get ${DIGEST_KEY}`, 'list']);
    expect(sends).toEqual([]);
    expect(blobs.record()).toBeNull();
  });

  it('a value that is not the game\'s is dropped, and the next player is shown in its place', async () => {
    const blobs = new FakeBlobs();
    blobs.data.set(activityKey('BAD', T0), { value: JSON.stringify({ lastActivity: 'x' }), etag: '"b"' });
    blobs.data.set(activityKey('ELSE', T0), { value: JSON.stringify({ lastActivity: T0 + 5 * MINUTE, streak: 2 }), etag: '"c"' });
    blobs.data.set(activityKey('NULL', T0), { value: 'null', etag: '"d"' });
    blobs.answer('GOOD', 6, T0 + 1000);
    const { emailer, sends } = recorder();
    expect(await run(blobs, emailer, T0 + 10 * MINUTE)).toBe(1);
    expect(sends[0].text).toContain('Anonymous player GOOD: their streak when they stopped was 6');
    expect(blobs.activity()).toEqual([]);
  });

  it('too many values that are not the game\'s: nothing sent, and those read are still deleted', async () => {
    const blobs = new FakeBlobs();
    for (let i = 0; i < 41; i++) blobs.data.set(activityKey(id(i), T0), { value: '{}', etag: `"x${i}"` });
    blobs.answer(id(0), 1, T0 - MINUTE);
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(0);
    expect(lines).toEqual(['idle digest: too many players could not be read; nothing sent']);
    expect(sends).toEqual([]);
    // The 40 read and the older key of id(0) are gone; the one not read is left for the next run.
    expect(blobs.activity()).toEqual([activityKey(id(40), T0)]);
    expect(await run(blobs, emailer, T0 + 11 * MINUTE)).toBe(0);
    expect(blobs.activity()).toEqual([]);
  });

  it('a key deleted while the run reads: nothing sent, the clean-up still runs, the next run sends', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    blobs.answer('Q', 1, T0);
    blobs.answer('Q', 1, T0 - MINUTE);
    blobs.beforeGet = (key) => {
      if (key.endsWith('/P')) blobs.data.delete(key);
    };
    const { emailer, sends } = recorder();
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(0);
    expect(lines).toEqual(['idle digest: the store changed during the run; the next run sends']);
    expect(blobs.activity()).toEqual([activityKey('Q', T0)]);
    blobs.beforeGet = () => {};
    expect(await run(blobs, emailer, T0 + 11 * MINUTE)).toBe(1);
    expect(sends).toHaveLength(1);
  });

  it('a record that is not the game\'s counts as none, and its ETag still guards the claim', async () => {
    const blobs = new FakeBlobs();
    blobs.data.set(DIGEST_KEY, { value: '"junk"', etag: '"r"' });
    blobs.answer('P', 1, T0);
    const { emailer } = recorder();
    expect(await run(blobs, emailer, T0 + 10 * MINUTE)).toBe(1);
    expect(blobs.record()).toEqual({ lastDigestAt: T0, sentThrough: Math.floor(T0 / MINUTE) + 4 });
    expect(blobs.ops).toContain(`set ${DIGEST_KEY}`);
  });

  it('a record read without its ETag takes it from the listing; with none at all, nothing is sent', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    const { emailer, sends } = recorder();
    blobs.data.set(DIGEST_KEY, { value: JSON.stringify({ lastDigestAt: T0 - QUARTER, sentThrough: null }), etag: '"r"' });
    blobs.readEtags = false;
    blobs.listEtags = false;
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(0);
    expect(lines).toEqual(['idle digest of 1 player(s) failed: Error: the digest record has no ETag']);
    expect(blobs.activity()).toHaveLength(1);
    blobs.listEtags = true;
    const [a, b] = await Promise.all([run(blobs, emailer, T0 + 10 * MINUTE), run(blobs, emailer, T0 + 10 * MINUTE)]);
    expect(a + b).toBe(1);
    expect(sends).toHaveLength(1);
  });

  it('a record changed between the claim and the end of the send is not overwritten', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    const { emailer, sends } = held();
    const lines: string[] = [];
    const p = run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) });
    await until(() => sends.length === 1);
    blobs.data.set(DIGEST_KEY, { value: JSON.stringify({ lastDigestAt: T0, sentThrough: 1 }), etag: '"other"' });
    sends[0].done();
    expect(await p).toBe(1);
    expect(lines).toEqual(['idle digest: the record changed after the send; it was not written']);
    expect(blobs.record()).toEqual({ lastDigestAt: T0, sentThrough: 1 });
  });

  it('does not reject, and does nothing with email off or an idle time that is not a number', async () => {
    const blobs = new FakeBlobs();
    blobs.answer('P', 1, T0);
    const { emailer, sends } = recorder();
    expect(await run(blobs, { enabled: false, send: async () => {} }, T0 + 10 * MINUTE)).toBe(0);
    expect(blobs.ops).toEqual([]);
    const lines: string[] = [];
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { idleMs: Number.NaN, log: (m) => lines.push(m) })).toBe(0);
    expect(lines).toEqual(['idle digest: IDLE_MINUTES is not a number of minutes; nothing sent']);
    blobs.failList = true;
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { log: (m) => lines.push(m) })).toBe(0);
    expect(lines.at(-1)).toBe('idle digest: the run failed (Error)');
    const throwing = () => {
      throw new Error('log down');
    };
    await expect(run(blobs, emailer, T0 + 10 * MINUTE, { log: throwing })).resolves.toBe(0);
    expect(sends).toEqual([]);
  });
});

describe('a run inside its 30 seconds (the deadlines)', () => {
  it('a slow listing stops at listByMs, as if cut, and says so', async () => {
    const blobs = new FakeBlobs();
    blobs.pageSize = 1;
    blobs.cost.list = 3_000;
    for (let i = 0; i < 5; i++) blobs.answer(id(i), 1, T0 - (10 + i) * MINUTE);
    const lines: string[] = [];
    const { emailer } = recorder();
    expect(await run(blobs, emailer, T0, { clock: blobs.clock, log: (m) => lines.push(m) })).toBe(3);
    expect(lines[0]).toBe('idle digest: the listing stopped at 3 keys; players past them, the longest idle, are dropped unsent');
  });

  it('no claim, so no email, after claimByMs: the players wait for the next slot', async () => {
    const blobs = new FakeBlobs();
    blobs.cost.get = 7_000;
    blobs.answer(id(1), 1, T0);
    const lines: string[] = [];
    const { emailer, sends } = recorder();
    expect(await run(blobs, emailer, T0 + 10 * MINUTE, { clock: blobs.clock, log: (m) => lines.push(m) })).toBe(0);
    expect(lines).toEqual(['idle digest of 1 player(s) failed: Error: the run is too late to send; the next slot sends']);
    expect(sends).toEqual([]);
    expect(blobs.record()).toBeNull();
    expect(blobs.activity()).toHaveLength(1);
    blobs.cost.get = 0;
    expect(await run(blobs, emailer, T0 + 15 * MINUTE, { clock: blobs.clock })).toBe(1);
  });

  it('no delete starts after deleteByMs; the rest wait for the next run', async () => {
    const blobs = new FakeBlobs();
    blobs.cost.delete = 1_000;
    for (let i = 0; i < 40; i++) blobs.answer('P', 1, T0 - i * MINUTE);
    const lines: string[] = [];
    const { emailer } = recorder();
    await run(blobs, emailer, T0, { clock: blobs.clock, log: (m) => lines.push(m), limits: { concurrency: 1 } });
    // 23 started by 22 s (the first at 0 s); 39 older keys in all.
    expect(blobs.ops.filter((o) => o.startsWith('delete'))).toHaveLength(LIMITS.deleteByMs / 1000 + 1);
    expect(lines).toEqual([`idle digest: ${39 - (LIMITS.deleteByMs / 1000 + 1)} key(s) not deleted; the next run goes on`]);
  });
});

describe('the order of the deletes, when the deadline comes first', () => {
  it('keys past the day, older keys and players over the cap go before the keys of players already sent', async () => {
    const blobs = new FakeBlobs();
    blobs.cost.delete = 1_000;
    // 30 players sent at an earlier digest, then 5 older keys of a player still playing and 5 keys past the day.
    for (let i = 0; i < 30; i++) blobs.answer(id(i), 1, T0 - 60 * MINUTE);
    blobs.data.set(DIGEST_KEY, { value: JSON.stringify({ lastDigestAt: T0 - QUARTER, sentThrough: Math.floor(T0 / MINUTE) - 50 }), etag: '"r"' });
    blobs.answer('P', 1, T0);
    for (let i = 1; i <= 5; i++) blobs.answer('P', 1, T0 - i * MINUTE);
    for (let i = 0; i < 5; i++) blobs.answer(id(100 + i), 1, T0 - 25 * 60 * MINUTE);
    const { emailer } = recorder();
    await run(blobs, emailer, T0, { clock: blobs.clock, limits: { concurrency: 1, deleteByMs: 12_000 } });
    const left = blobs.activity();
    // 13 deletes: the 5 past the day, the 5 older keys, then 3 of the 30 already sent.
    expect(left).toHaveLength(1 + 27);
    expect(left).toContain(activityKey('P', T0));
    expect(left.filter((k) => k.endsWith('/P'))).toHaveLength(1);
    expect(left.some((k) => k.includes(id(100).slice(0, 8)))).toBe(false);
  });
});

describe('under load (review R-ED.1-1)', () => {
  /** Runs every quarter hour, each a few seconds late, with what one run can do set by the store's op costs. */
  async function quarterHours(blobs: FakeBlobs, n: number, arrivals: (q: number) => number, firstId: { n: number }) {
    const { emailer, sends } = recorder();
    let counted = 0;
    let most = 0;
    for (let q = 1; q <= n; q++) {
      const start = T0 + (q - 1) * QUARTER;
      const count = arrivals(q);
      for (let i = 0; i < count; i++) blobs.answer(id(firstId.n++), 1, start + Math.floor((i * QUARTER) / Math.max(1, count)));
      blobs.now = 0;
      counted += await runDigest({ blobs, emailer, idleMs: IDLE, now: T0 + q * QUARTER + 4_000, clock: blobs.clock, log: () => {} });
      most = Math.max(most, blobs.activity().length);
    }
    return { sends, counted, most };
  }

  function loadStore(): FakeBlobs {
    const blobs = new FakeBlobs();
    blobs.keepOps = false;
    // What a run can do: a list page 100 ms, a read 30 ms, a delete 5 ms (16 at once in Netlify: 5 ms each in turn here).
    blobs.cost = { list: 100, get: 30, set: 30, delete: 5 };
    return blobs;
  }

  it('2,000 new players a quarter hour for a day: the store stays bounded and each player is in exactly one digest', async () => {
    const blobs = loadStore();
    const ids = { n: 0 };
    const { sends, counted, most } = await quarterHours(blobs, 96 + 4, (q) => (q <= 96 ? 2000 : 0), ids);
    expect(ids.n).toBe(192_000);
    expect(counted).toBe(192_000);
    expect(most).toBeLessThan(5_000);
    expect(blobs.activity()).toEqual([]);
    expect(sends.length).toBeLessThanOrEqual(100);
  }, 60_000);

  it('a burst of 45,000 players in four minutes: one digest, then none, and the store empties', async () => {
    const blobs = loadStore();
    const ids = { n: 0 };
    for (let i = 0; i < 45_000; i++) blobs.answer(id(ids.n++), 1, T0 + Math.floor(i / 11_250) * MINUTE + (i % 1000));
    const { sends, counted } = await quarterHours(blobs, 16, () => 0, ids);
    expect(sends.map((s) => s.subject)).toEqual(['10000 players stopped playing']);
    expect(counted).toBe(10_000);
    expect(blobs.activity()).toEqual([]);
  }, 60_000);
});

describe('planStore', () => {
  it('keeps the newest key of each player; drops keys past the day, older keys and players over the cap, and those already sent last', () => {
    const at = T0 + 60 * MINUTE;
    const keys = [
      activityKey('A', T0 + 50 * MINUTE),
      activityKey('A', T0 + 40 * MINUTE),
      activityKey('OLD', T0 - 24 * 60 * MINUTE),
      activityKey('SENT', T0),
      activityKey('B', T0 + 30 * MINUTE),
      activityKey('C', T0 + 20 * MINUTE),
      'a/not-a-key',
    ];
    const plan = planStore(keys, at, Math.floor(T0 / MINUTE), 24 * 60 * MINUTE, 2);
    expect(plan.current.map((e) => e.id)).toEqual(['A', 'B']);
    expect(plan.drop).toEqual([keys[2], keys[1], keys[5]]);
    expect(plan.covered).toEqual([keys[3]]);
  });
});
