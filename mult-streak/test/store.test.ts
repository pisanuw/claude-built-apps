import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MemoryActivityStore, FileActivityStore, KEEP_MS, MAX_ENTRIES, type Activity, type StoreLimits } from '../src/store.js';
import { DIGEST_EVERY_MS, digestText, NoopEmailer, ResendEmailer, sendDigest, startDigests, type Emailer } from '../src/email.js';

const IDLE = 15 * 60 * 1000;

describe('MemoryActivityStore', () => {
  it('records activity and finds idle, unnotified players', () => {
    const s = new MemoryActivityStore();
    s.touch('a', 5, 0);
    s.touch('b', 2, 0);
    s.touch('c', 0, IDLE); // recent: not idle at IDLE + 1
    const idle = s.idleUnnotified(IDLE, IDLE + 1);
    const ids = idle.map((x) => x.id).sort();
    expect(ids).toEqual(['a', 'b']);
  });

  it('does not return players already emailed', () => {
    const s = new MemoryActivityStore();
    s.touch('a', 5, 0);
    s.markEmailed('a');
    expect(s.idleUnnotified(IDLE, IDLE + 1)).toHaveLength(0);
  });

  it('touch resets the emailed flag (new idle period)', () => {
    const s = new MemoryActivityStore();
    s.touch('a', 5, 0);
    s.markEmailed('a');
    s.touch('a', 6, 1000);
    expect(s.idleUnnotified(IDLE, 1000 + IDLE + 1)).toHaveLength(1);
  });

  it('a player emailed is dropped; a return makes a new entry', () => {
    const s = new MemoryActivityStore();
    s.touch('a', 5, 0);
    s.touch('b', 1, 0);
    s.markEmailed('a');
    expect(s.all().map((x) => x.id)).toEqual(['b']);
    s.markEmailed('nobody');
    s.touch('a', 0, 10);
    expect(s.all().map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('keeps at most maxEntries players; the longest idle go first', () => {
    const s = new MemoryActivityStore({ maxEntries: 3 });
    for (const [id, t] of [['a', 1], ['b', 2], ['c', 3]] as const) s.touch(id, 0, t);
    s.touch('a', 4, 4); // active again: now the most recent
    s.touch('d', 0, 5);
    expect(s.all().map((x) => x.id)).toEqual(['c', 'a', 'd']);
    expect(s.all().find((x) => x.id === 'a')?.streak).toBe(4);
  });

  it('over the cap the visitors who never answered go first, then the longest idle player', () => {
    const s = new MemoryActivityStore({ maxEntries: 3 });
    s.touch('p1', 1, 1, true);
    s.touch('v1', 0, 2);
    s.touch('p2', 1, 3, true);
    s.touch('v2', 0, 4);
    expect(s.all().map((x) => x.id)).toEqual(['p1', 'p2', 'v2']);
    // A visitor who answers is a player from then on.
    s.touch('v2', 1, 5, true);
    s.touch('p3', 1, 6, true);
    expect(s.all().map((x) => x.id)).toEqual(['p2', 'v2', 'p3']);
  });

  it('10,000 visitors without a cookie do not push out a player who answered: the player is in the digest', async () => {
    const s = new MemoryActivityStore();
    s.touch('player-1', 4, 0, true);
    for (let i = 0; i < 10_000; i++) s.touch(`visitor-${i}`, 0, 1 + i);
    expect(s.all()).toHaveLength(10_000);
    const sent: string[] = [];
    const emailer: Emailer = { enabled: true, async send(_s, text) { sent.push(text); } };
    expect(await sendDigest(s, emailer, IDLE, 6 * 60_000 + IDLE)).toBe(1);
    expect(sent[0]).toContain('Anonymous player player-1:');
  });

  it('a player with no activity for keepMs is dropped at the next touch, emailed or not', () => {
    const s = new MemoryActivityStore({ keepMs: 1000 });
    s.touch('a', 0, 0);
    s.touch('b', 0, 500);
    s.touch('c', 0, 1000);
    expect(s.all()).toHaveLength(3);
    s.touch('d', 0, 1001);
    expect(s.all().map((x) => x.id)).toEqual(['b', 'c', 'd']);
    s.touch('e', 0, 1_000_000);
    expect(s.all().map((x) => x.id)).toEqual(['e']);
  });

  it('defaults to 10,000 players and a day', () => {
    expect(MAX_ENTRIES).toBe(10_000);
    expect(KEEP_MS).toBe(24 * 60 * 60 * 1000);
    const s = new MemoryActivityStore();
    for (let i = 0; i < MAX_ENTRIES + 5; i++) s.touch(`id-${i}`, 0, i);
    expect(s.all()).toHaveLength(MAX_ENTRIES);
    expect(s.all()[0].id).toBe('id-5');
  });
});

/** A map that counts the players the store's code looks at, so a test sees the work one request does. */
class CountingMap extends Map<string, Activity> {
  seen = 0;
  private counted<T>(it: IterableIterator<T>): IterableIterator<T> {
    const count = () => this.seen++;
    return (function* () {
      for (const x of it) {
        count();
        yield x;
      }
    })();
  }
  override values(): ReturnType<Map<string, Activity>['values']> {
    return this.counted(super.values()) as unknown as ReturnType<Map<string, Activity>['values']>;
  }
  override entries(): ReturnType<Map<string, Activity>['entries']> {
    return this.counted(super.entries()) as unknown as ReturnType<Map<string, Activity>['entries']>;
  }
  override [Symbol.iterator](): ReturnType<Map<string, Activity>['entries']> {
    return this.entries();
  }
}

class CountedStore extends MemoryActivityStore {
  readonly counter = new CountingMap();
  constructor(limits?: StoreLimits) {
    super(limits);
    this.map = this.counter;
  }
}

describe('what one request costs the store', () => {
  // A request only records (app.ts, record); the digest goes from the background sweep, once a minute.
  it('stays the same however many players it has seen: each request looks at a few, and sends nothing', async () => {
    const s = new CountedStore();
    const subjects: string[] = [];
    const emailer: Emailer = { enabled: true, async send(subject) { subjects.push(subject); } };
    const most = { first1000: 0, all: 0 };
    let inDigests = 0;
    // A new player every second for 50,000 seconds, each answering once: each is idle after 15 minutes.
    for (let i = 0; i < 50_000; i++) {
      const now = i * 1000;
      s.counter.seen = 0;
      s.touch(`id-${i}`, 0, now, true);
      if (i < 1000) most.first1000 = Math.max(most.first1000, s.counter.seen);
      most.all = Math.max(most.all, s.counter.seen);
      if (i % 60 === 0) inDigests += await sendDigest(s, emailer, IDLE, now);
    }
    expect(most.all).toBeLessThanOrEqual(2);
    expect(most.all).toBe(most.first1000);
    // One digest every 15 minutes at most: 50,000 seconds hold 55 full intervals.
    expect(subjects.length).toBeLessThanOrEqual(Math.ceil(50_000_000 / DIGEST_EVERY_MS));
    expect(subjects.length).toBeGreaterThan(50);
    expect(inDigests + s.all().length).toBe(50_000);
  });

  it('stays the same however many players it has seen: with no email, the players kept stop at the cap', () => {
    const s = new CountedStore({ maxEntries: 1000 });
    let most = 0;
    for (let i = 0; i < 50_000; i++) {
      s.counter.seen = 0;
      s.touch(`id-${i}`, 0, i);
      most = Math.max(most, s.counter.seen);
    }
    expect(s.all()).toHaveLength(1000);
    expect(s.all()[0].id).toBe('id-49000');
    expect(most).toBeLessThanOrEqual(2);
  });

  it('the idle check stops at the first player still active', () => {
    const s = new CountedStore();
    for (let i = 0; i < 10_000; i++) s.touch(`id-${i}`, 0, i);
    s.counter.seen = 0;
    expect(s.idleUnnotified(IDLE, 10_000)).toEqual([]);
    expect(s.counter.seen).toBe(1);
  });
});

describe('FileActivityStore', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'mstreak-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('persists across instances', () => {
    const file = path.join(dir, 'a.json');
    const s1 = new FileActivityStore(file);
    s1.touch('a', 7, 0);
    s1.flush();
    expect(existsSync(file)).toBe(true);

    // Loaded within the day the store keeps a player.
    const s2 = new FileActivityStore(file, { now: () => 1000 });
    expect(s2.all().find((x) => x.id === 'a')?.streak).toBe(7);
  });

  it('starts empty when the file is absent', () => {
    const s = new FileActivityStore(path.join(dir, 'missing.json'));
    expect(s.all()).toHaveLength(0);
  });

  it('a request does not write the file: one write later takes every change made by then', () => {
    const file = path.join(dir, 'a.json');
    const s = new FileActivityStore(file, { writeDelayMs: 60_000 });
    for (let i = 0; i < 20_000; i++) s.touch(`id-${i}`, 0, i);
    expect(existsSync(file)).toBe(false);
    s.flush();
    const written = (JSON.parse(readFileSync(file, 'utf8')) as { players: Activity[] }).players;
    expect(written).toHaveLength(MAX_ENTRIES);
    expect(written[0].id).toBe('id-10000');
    // At most the cap, whatever the players seen: about 70 bytes each.
    expect(statSync(file).size).toBeLessThan(MAX_ENTRIES * 100);
    // Nothing changed since: no write.
    rmSync(file);
    s.flush();
    expect(existsSync(file)).toBe(false);
    s.markEmailed('id-10000');
    s.flush();
    expect((JSON.parse(readFileSync(file, 'utf8')) as { players: Activity[] }).players[0].id).toBe('id-10001');
  });

  it('writes by itself writeDelayMs after a change, once', async () => {
    const file = path.join(dir, 'a.json');
    const s = new FileActivityStore(file, { writeDelayMs: 20 });
    s.touch('a', 1, 0);
    s.touch('b', 2, 1);
    expect(existsSync(file)).toBe(false);
    await new Promise((r) => setTimeout(r, 80));
    expect((JSON.parse(readFileSync(file, 'utf8')) as { players: Activity[] }).players.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('a write that fails does not throw, on a request or in its timer', async () => {
    const blocker = path.join(dir, 'not-a-dir');
    writeFileSync(blocker, 'x');
    const s = new FileActivityStore(path.join(blocker, 'a.json'), { writeDelayMs: 5 });
    expect(() => s.touch('a', 0, 0)).not.toThrow();
    await new Promise((r) => setTimeout(r, 30));
    s.touch('b', 0, 1);
    expect(() => s.flush()).not.toThrow();
    expect(s.all()).toHaveLength(2);
  });

  it('loads the most recent players, by last activity, and none already emailed or malformed', () => {
    const file = path.join(dir, 'a.json');
    // The list alone: the file as it was before digests.
    const rows = [
      { id: 'late', lastActivity: 30, streak: 3, emailed: false, answered: true },
      { id: 'early', lastActivity: 10, streak: 1, emailed: false },
      { id: 'sent', lastActivity: 40, streak: 4, emailed: true },
      { id: 'mid', lastActivity: 20, streak: 2, emailed: false },
      { id: 5, lastActivity: 50, streak: 0, emailed: false },
      { id: 'nan', lastActivity: 'x', streak: 0, emailed: false },
      null,
    ];
    writeFileSync(file, JSON.stringify(rows));
    const s = new FileActivityStore(file, { maxEntries: 2, now: () => 100 });
    expect(s.all().map((x) => x.id)).toEqual(['mid', 'late']);
    expect(s.all().map((x) => x.answered)).toEqual([false, true]);
    expect(s.idleUnnotified(5, 100).map((x) => x.id)).toEqual(['mid', 'late']);
    expect(s.lastDigestAt()).toBeNull();
  });

  it('keeps when the last digest was attempted, and whether each player answered', () => {
    const file = path.join(dir, 'a.json');
    const s1 = new FileActivityStore(file);
    s1.touch('a', 1, 10, true);
    s1.touch('a', 2, 20);
    s1.touch('b', 0, 30);
    s1.setLastDigestAt(1234);
    s1.flush();
    const s2 = new FileActivityStore(file, { now: () => 2000 });
    expect(s2.lastDigestAt()).toBe(1234);
    expect(s2.all().map((x) => [x.id, x.streak, x.answered])).toEqual([['a', 2, true], ['b', 0, false]]);
    writeFileSync(file, JSON.stringify({ lastDigestAt: 'x', players: 'y' }));
    const s3 = new FileActivityStore(file);
    expect(s3.lastDigestAt()).toBeNull();
    expect(s3.all()).toEqual([]);
  });

  it('a player from the file past the day is not loaded', () => {
    const file = path.join(dir, 'a.json');
    const DAY = 24 * 60 * 60 * 1000;
    writeFileSync(file, JSON.stringify({ lastDigestAt: null, players: [
      { id: 'old', lastActivity: 0, streak: 1, emailed: false, answered: true },
      { id: 'edge', lastActivity: DAY, streak: 1, emailed: false, answered: true },
      { id: 'new', lastActivity: 3 * DAY - 1000, streak: 2, emailed: false, answered: true },
    ] }));
    expect(new FileActivityStore(file, { now: () => 2 * DAY }).all().map((x) => x.id)).toEqual(['edge', 'new']);
    expect(new FileActivityStore(file, { now: () => 3 * DAY }).all().map((x) => x.id)).toEqual(['new']);
  });

  it('a file that is not a list of players, or not JSON, starts empty', () => {
    const file = path.join(dir, 'a.json');
    writeFileSync(file, '{"x":"y"}');
    expect(new FileActivityStore(file).all()).toEqual([]);
    writeFileSync(file, '{not json');
    expect(new FileActivityStore(file).all()).toEqual([]);
  });
});

describe('sendDigest', () => {
  const held = () => {
    const sends: { subject: string; text: string; done: () => void; fail: () => void }[] = [];
    const emailer: Emailer = {
      enabled: true,
      send: (subject, text) => new Promise<void>((resolve, reject) => sends.push({ subject, text, done: resolve, fail: () => reject(new Error('down')) })),
    };
    return { emailer, sends };
  };

  it('does nothing when the emailer is disabled', async () => {
    const s = new MemoryActivityStore();
    s.touch('a', 5, 0, true);
    expect(await sendDigest(s, new NoopEmailer(), IDLE, IDLE + 1)).toBe(0);
    expect(s.lastDigestAt()).toBeNull();
  });

  it('sends one digest of the idle players who answered, then drops them: each is in one digest that was sent', async () => {
    const s = new MemoryActivityStore();
    s.touch('aaaaaaaa-1', 9, 0, true);
    s.touch('bbbbbbbb-2', 10, 0, true);
    const calls: { subject: string; text: string }[] = [];
    const emailer: Emailer = { enabled: true, async send(subject, text) { calls.push({ subject, text }); } };
    expect(await sendDigest(s, emailer, IDLE, IDLE + 60_000)).toBe(2);
    expect(calls).toHaveLength(1);
    expect(calls[0].subject).toBe('2 players stopped playing');
    expect(calls[0].text.split('\n')).toEqual([
      '2 players stopped answering multiplication problems since the last digest.',
      '',
      'Anonymous player aaaaaaaa: their streak when they stopped was 9; idle for about 16 minute(s); last active 1970-01-01T00:00:00.000Z.',
      'Anonymous player bbbbbbbb: reached a winning streak of 10 and is now locked out for 24 hours; idle for about 16 minute(s); last active 1970-01-01T00:00:00.000Z.',
    ]);
    expect(s.all()).toEqual([]);
    expect(await sendDigest(s, emailer, IDLE, IDLE + 2 * DIGEST_EVERY_MS)).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it('at most one every 15 minutes, counted from the last attempt; nothing to say is no digest', async () => {
    const s = new MemoryActivityStore();
    const calls: string[] = [];
    const emailer: Emailer = { enabled: true, async send(subject) { calls.push(subject); } };
    expect(await sendDigest(s, emailer, IDLE, 0)).toBe(0);
    expect(s.lastDigestAt()).toBeNull();
    s.touch('a', 1, 0, true);
    const t = IDLE;
    expect(await sendDigest(s, emailer, IDLE, t)).toBe(1);
    // Another player, idle already: the sweeps of the next 14 minutes still send nothing.
    s.touch('b', 1, 0, true);
    for (let m = 1; m < 15; m++) expect(await sendDigest(s, emailer, IDLE, t + m * 60_000), `minute ${m}`).toBe(0);
    expect(await sendDigest(s, emailer, IDLE, t + DIGEST_EVERY_MS)).toBe(1);
    expect(calls).toEqual(['1 player stopped playing', '1 player stopped playing']);
  });

  it('a send that fails keeps its players for the next digest, 15 minutes on', async () => {
    const s = new MemoryActivityStore();
    s.touch('a', 3, 0, true);
    const { emailer, sends } = held();
    const lines: string[] = [];
    const first = sendDigest(s, emailer, IDLE, IDLE, (m) => lines.push(m));
    sends[0].fail();
    expect(await first).toBe(0);
    expect(lines).toEqual(['idle digest of 1 player(s) failed: Error: down']);
    s.touch('b', 4, 60_000, true);
    expect(await sendDigest(s, emailer, IDLE, IDLE + 5 * 60_000)).toBe(0);
    expect(sends).toHaveLength(1);
    const next = sendDigest(s, emailer, IDLE, IDLE + DIGEST_EVERY_MS);
    expect(sends).toHaveLength(2);
    expect(sends[1].subject).toBe('2 players stopped playing');
    sends[1].done();
    expect(await next).toBe(2);
    expect(s.all()).toEqual([]);
  });

  it('a player who plays again while the digest is sent stays for the next one', async () => {
    const s = new MemoryActivityStore();
    const MIN = 60_000;
    s.touch('P', 3, 0, true);
    s.touch('Q', 1, 0, true);
    const { emailer, sends } = held();
    const p = sendDigest(s, emailer, 5 * MIN, 6 * MIN);
    // P answers again while the provider has not answered.
    s.touch('P', 4, 6 * MIN + 1000, true);
    sends[0].done();
    expect(await p).toBe(2);
    expect(s.all().map((x) => [x.id, x.streak])).toEqual([['P', 4]]);
    const next = sendDigest(s, emailer, 5 * MIN, 6 * MIN + DIGEST_EVERY_MS);
    expect(sends).toHaveLength(2);
    expect(sends[1].text).toContain('Anonymous player P: their streak when they stopped was 4');
    sends[1].done();
    expect(await next).toBe(1);
    // markEmailed with no time drops whatever entry there is, as before.
    s.touch('R', 0, 0, true);
    s.markEmailed('R');
    expect(s.all()).toEqual([]);
  });

  it('a digest is written to the file at once: a restart neither sends it again nor sends early', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mstreak-flush-'));
    try {
      const file = path.join(dir, 'a.json');
      const sent: string[] = [];
      const emailer: Emailer = { enabled: true, async send(subject) { sent.push(subject); } };
      // A write delay far longer than the test: only the digest's own write reaches the file.
      const one = new FileActivityStore(file, { writeDelayMs: 3_600_000, now: () => 0 });
      one.touch('a', 1, 0, true);
      expect(await sendDigest(one, emailer, IDLE, IDLE)).toBe(1);
      const two = new FileActivityStore(file, { writeDelayMs: 3_600_000, now: () => IDLE + 60_000 });
      expect(two.lastDigestAt()).toBe(IDLE);
      expect(two.all()).toEqual([]);
      expect(await sendDigest(two, emailer, IDLE, IDLE + 60_000)).toBe(0);
      // A failed send is written too: the attempt, and its players kept.
      const failing: Emailer = { enabled: true, async send() { throw new Error('down'); } };
      two.touch('b', 1, IDLE, true);
      expect(await sendDigest(two, failing, IDLE, IDLE + DIGEST_EVERY_MS)).toBe(0);
      const three = new FileActivityStore(file, { now: () => IDLE + DIGEST_EVERY_MS });
      expect(three.lastDigestAt()).toBe(IDLE + DIGEST_EVERY_MS);
      expect(three.all().map((x) => x.id)).toEqual(['b']);
      expect(sent).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the start counts as a digest: the first one goes 15 minutes after it at the earliest', async () => {
    const s = new MemoryActivityStore();
    s.touch('a', 1, 0, true);
    const sent: string[] = [];
    const emailer: Emailer = { enabled: true, async send(subject) { sent.push(subject); } };
    let clock = IDLE;
    const timer = startDigests(s, emailer, IDLE, () => {}, { everyMs: 2, now: () => clock });
    try {
      expect(s.lastDigestAt()).toBe(IDLE);
      await new Promise((r) => setTimeout(r, 30));
      expect(sent).toEqual([]);
      clock = IDLE + DIGEST_EVERY_MS;
      await new Promise((r) => setTimeout(r, 30));
      expect(sent).toEqual(['1 player stopped playing']);
    } finally {
      clearInterval(timer ?? undefined);
    }
    // With email off there is no sweep and nothing is counted.
    const off = new MemoryActivityStore();
    expect(startDigests(off, new NoopEmailer(), IDLE)).toBeNull();
    expect(off.lastDigestAt()).toBeNull();
  });

  it('a sweep while the provider has not answered sends nothing', async () => {
    const s = new MemoryActivityStore();
    s.touch('a', 3, 0, true);
    const { emailer, sends } = held();
    const first = sendDigest(s, emailer, IDLE, IDLE);
    expect(await sendDigest(s, emailer, IDLE, IDLE + 60_000)).toBe(0);
    expect(sends).toHaveLength(1);
    sends[0].done();
    expect(await first).toBe(1);
  });

  it('a store that throws is one log line, never a rejection', async () => {
    const s = new MemoryActivityStore();
    s.idleUnnotified = () => {
      throw new Error('store');
    };
    const lines: string[] = [];
    const emailer: Emailer = { enabled: true, async send() {} };
    expect(await sendDigest(s, emailer, IDLE, IDLE, (m) => lines.push(m))).toBe(0);
    expect(lines).toEqual(['idle digest failed: Error: store']);
    expect(await sendDigest(s, emailer, IDLE, IDLE, () => { throw new Error('log'); })).toBe(0);
  });

  it('the interval is kept in the file: another process that reads it keeps to it', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mstreak-digest-'));
    try {
      const file = path.join(dir, 'a.json');
      const calls: string[] = [];
      const emailer: Emailer = { enabled: true, async send(subject) { calls.push(subject); } };
      const one = new FileActivityStore(file);
      one.touch('a', 1, 0, true);
      expect(await sendDigest(one, emailer, IDLE, IDLE)).toBe(1);
      one.flush();
      // Another invocation, with the same file.
      const two = new FileActivityStore(file);
      two.touch('b', 1, 0, true);
      expect(await sendDigest(two, emailer, IDLE, IDLE + 60_000)).toBe(0);
      expect(await sendDigest(two, emailer, IDLE, IDLE + DIGEST_EVERY_MS)).toBe(1);
      expect(calls).toHaveLength(2);
      two.flush();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lists at most 20 players, then says how many more', () => {
    const players = Array.from({ length: 23 }, (_, i) => ({ id: `${String(i).padStart(8, '0')}-x`, lastActivity: 0, streak: i, emailed: false, answered: true }));
    const { subject, text } = digestText(players, 60_000);
    expect(subject).toBe('23 players stopped playing');
    const lines = text.split('\n');
    expect(lines).toHaveLength(2 + 20 + 1);
    expect(lines.at(-1)).toBe('and 3 more');
    expect(digestText(players.slice(0, 20), 60_000).text).not.toContain('more');
  });
});

describe('ResendEmailer', () => {
  it('posts to the Resend API and resolves on 200', async () => {
    let captured: any = null;
    const fakeFetch = (async (_url: string, init: any) => {
      captured = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => '' } as Response;
    }) as unknown as typeof fetch;
    const e = new ResendEmailer({
      apiKey: 'k',
      from: 'mult-streak@hintwise.org',
      to: 'me@example.com',
      fetchImpl: fakeFetch,
    });
    await e.send('hi', 'body');
    expect(captured.from).toBe('mult-streak@hintwise.org');
    expect(captured.to).toEqual(['me@example.com']);
  });

  it('throws on a non-OK response', async () => {
    const fakeFetch = (async () =>
      ({ ok: false, status: 403, text: async () => 'nope' }) as Response) as unknown as typeof fetch;
    const e = new ResendEmailer({ apiKey: 'k', from: 'f', to: 't', fetchImpl: fakeFetch });
    await expect(e.send('s', 'b')).rejects.toThrow(/403/);
  });
});
