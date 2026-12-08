import { KEEP_MS, MAX_ENTRIES, MemoryActivityStore, type Activity, type ActivityStore } from './store.js';
import { DIGEST_EVERY_MS, DIGEST_LINES, sendDigest, type Emailer } from './email.js';

/**
 * mult-streak-edge's idle digest on Netlify (owner, 7 December 2026, question 4,
 * option 1). A Netlify function keeps no disk and no process between requests,
 * so the players live in a Netlify Blobs store shared by the two functions:
 *
 * - The request path (netlify/functions/api.mjs) records an answer as one blind
 *   write of one small key, `a/<minute>/<id>`, holding the time and the streak:
 *   no read, no other key, the same work whatever the store holds. A request
 *   that is not an answer writes nothing, so a visitor who never answered is
 *   never stored. A request never sends. When the store fails, the instance
 *   stops writing for a minute (one log line), so an answer waits at most
 *   SETTLE_MS once, not on every answer.
 * - The scheduled function (netlify/functions/digest.mjs, every 15 minutes)
 *   lists the keys, keeps the newest key of each player, at most MAX_ENTRIES
 *   players (the longest idle go first) and none past KEEP_MS, and sends the
 *   digest with the hub's own `sendDigest`: the same rules, the same wording.
 *
 * Why not the hub's store as shards: the API function runs in Netlify's Lambda
 * compatibility mode (serverless-http), where Netlify Blobs offers eventual
 * consistency only (`connectLambda` sets no uncached URL), so a read-change-write
 * of a shared blob could read a stale copy. Keys that a request only ever
 * writes need no read. The minute in the key name lets the sweep tell who is
 * idle from the listing alone; it reads values only for the lines it prints.
 *
 * The digest is counted in the schedule's quarter hours (`digestSlot`): at most
 * one per slot, whenever in its slot a run starts, so a late run does not make
 * the next one wait. Who is idle is counted in whole minutes. Two runs in one
 * slot send one digest: the one that writes the digest record first (a
 * conditional write) sends, and the email carries the slot as Resend's
 * Idempotency-Key (netlify.ts), so the provider too sends one per slot.
 *
 * Every key is removed by the sweep only, one delete each, until a deadline in
 * the run: the store stays bounded while answers come more slowly than a run
 * deletes (thousands a run). Above that it grows while the load lasts; the
 * listing is then cut at `listPages` (newest first), the players beyond it are
 * dropped unsent, as the cap drops the longest idle, and no player is in two
 * digests.
 */

/** The Netlify Blobs store both functions open (site-wide, so it outlives a deploy). */
export const STORE_NAME = 'mult-streak-activity';
/** The digest record: `{ lastDigestAt, sentThrough }`, `lastDigestAt` being the slot of the last attempt. */
export const DIGEST_KEY = 'digest';
export const MINUTE = 60_000;

const PREFIX = 'a/';
const DIGITS = 10;
/** Keys hold the minute counted down from here, so a listing in key order starts with the newest. */
const TOP = 10 ** DIGITS - 1;
/** An id as the game makes it (crypto.randomUUID); anything else is not stored. */
const ID = /^[A-Za-z0-9-]{1,64}$/;
const KEY = /^a\/(\d{10})\/([A-Za-z0-9-]{1,64})$/;

/** What one scheduled run may do, so it ends inside Netlify's 30 seconds. Times are from the run's start. */
export interface SweepLimits {
  /** Pages of the listing (Netlify returns up to 1,000 keys a page). */
  listPages: number;
  /** Requests to the store at once. */
  concurrency: number;
  /** The listing stops here, as if cut. */
  listByMs: number;
  /** No claim, so no email, starts after this; the players wait for the next slot. */
  claimByMs: number;
  /** No delete starts after this; the rest wait for the next run. */
  deleteByMs: number;
}

export const LIMITS: SweepLimits = { listPages: 30, concurrency: 16, listByMs: 8_000, claimByMs: 12_000, deleteByMs: 22_000 };

/** How long a request waits for its write before it answers anyway (the write's own limit is shorter: netlify.ts). */
export const SETTLE_MS = 500;
/** After a write fails or is late, the instance records no answer for this long. */
export const PAUSE_MS = 60_000;

/** The start of the schedule's quarter hour that holds `now`: the digest's unit of time. */
export function digestSlot(now: number): number {
  return Math.floor(now / DIGEST_EVERY_MS) * DIGEST_EVERY_MS;
}

/** The part of a Netlify Blobs store (`@netlify/blobs` Store) used here, so tests run on a fake. */
export interface BlobStore {
  setJSON(key: string, value: unknown, options?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string }>;
  getWithMetadata(key: string, options: { type: 'json' }): Promise<{ data: unknown; etag?: string } | null>;
  list(options: { prefix: string; paginate: true }): AsyncIterable<{ blobs: { key: string; etag?: string }[] }>;
  delete(key: string): Promise<void>;
}

/** The key of a player's activity in the minute of `at`. */
export function activityKey(id: string, at: number): string {
  const minute = Math.floor(at / MINUTE);
  return `${PREFIX}${String(TOP - minute).padStart(DIGITS, '0')}/${id}`;
}

interface Entry {
  key: string;
  id: string;
  minute: number;
}

function parseKey(key: string): Entry | null {
  const m = KEY.exec(key);
  return m ? { key, id: m[2], minute: TOP - Number(m[1]) } : null;
}

/** The last millisecond of a minute: the latest a key of that minute can have been written. */
function minuteEnd(minute: number): number {
  return minute * MINUTE + MINUTE - 1;
}

/** An error's name for a log line, never its message (it can carry a URL). */
export function kind(err: unknown): string {
  try {
    return err instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(err.name) ? err.name : typeof err;
  } catch {
    return 'unknown';
  }
}

/** A log that cannot throw. */
function safeLog(log: ((msg: string) => void) | undefined): (msg: string) => void {
  return (msg) => {
    try {
      log?.(msg);
    } catch {
      /* nothing more to do */
    }
  };
}

/**
 * The request side's store (netlify/functions/api.mjs): `touch` with `answered`
 * starts the one write for that answer, and the handler waits for it with
 * `settle()`, at most SETTLE_MS, before it answers (Netlify may freeze the
 * function once it has answered; the write's own time limit is shorter, so it
 * is over by then and cannot land after a digest that covers its minute). A
 * write that fails or is late pauses recording in this instance for PAUSE_MS,
 * with one log line; answers in the pause are not recorded. Everything else is
 * the digest's (runDigest), so the rest of the interface is empty here. With
 * no store (email off), nothing is recorded.
 */
export class BlobsActivityStore implements ActivityStore {
  private pending: Promise<void>[] = [];
  private pausedUntil = Number.NEGATIVE_INFINITY;
  private readonly log: (msg: string) => void;
  private readonly settleMs: number;
  private readonly pauseMs: number;
  private readonly clock: () => number;

  constructor(
    private readonly blobs: (() => BlobStore) | null,
    opts: { log?: (msg: string) => void; settleMs?: number; pauseMs?: number; clock?: () => number } = {},
  ) {
    this.log = safeLog(opts.log);
    this.settleMs = opts.settleMs ?? SETTLE_MS;
    this.pauseMs = opts.pauseMs ?? PAUSE_MS;
    this.clock = opts.clock ?? Date.now;
  }

  touch(id: string, streak: number, now: number, answered = false): void {
    if (!this.blobs || !answered || !ID.test(id) || !Number.isFinite(now) || this.paused()) return;
    this.pending.push(this.write(this.blobs, activityKey(id, now), { lastActivity: now, streak }));
  }

  private paused(): boolean {
    return this.clock() < this.pausedUntil;
  }

  /** Starts the pause, with one line for it: a failure inside a pause says nothing more. */
  private pause(why: string): void {
    if (this.paused()) return;
    this.pausedUntil = this.clock() + this.pauseMs;
    this.log(`an answer was not recorded (${why}); answers are not recorded for ${Math.round(this.pauseMs / 1000)} s`);
  }

  private async write(blobs: () => BlobStore, key: string, value: { lastActivity: number; streak: number }): Promise<void> {
    try {
      await blobs().setJSON(key, value);
    } catch (err) {
      // Best effort: the game goes on.
      this.pause(kind(err));
    }
  }

  /** Waits for this request's writes, at most `settleMs`. It does not reject. */
  async settle(): Promise<void> {
    const pending = this.pending;
    this.pending = [];
    if (pending.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let late = false;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        late = true;
        resolve();
      }, this.settleMs);
      timer.unref?.();
    });
    await Promise.race([Promise.all(pending), limit]);
    clearTimeout(timer);
    if (late) this.pause('no answer from the store in time');
  }

  idleUnnotified(): Activity[] {
    return [];
  }

  markEmailed(): void {}

  lastDigestAt(): number | null {
    return null;
  }

  setLastDigestAt(): void {}

  flush(): void {}

  all(): Activity[] {
    return [];
  }
}

/** The players one run sees, in the order the hub's store keeps them, and what it marks emailed. */
class DigestSnapshot extends MemoryActivityStore {
  readonly emailed: string[] = [];

  constructor(players: Activity[], last: number | null) {
    super();
    for (const a of players) this.put(a);
    this.lastDigest = last;
  }

  override markEmailed(id: string, lastActivity?: number): void {
    const a = this.map.get(id);
    if (a && (lastActivity === undefined || a.lastActivity === lastActivity)) this.emailed.push(id);
    super.markEmailed(id, lastActivity);
  }
}

interface DigestRecord {
  /** The record's ETag, or null when there is no record yet. */
  etag: string | null;
  exists: boolean;
  lastDigestAt: number | null;
  /** After a digest that was sent: every player whose newest key is of this minute or before was in it. */
  sentThrough: number | null;
}

function finite(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? x : null;
}

async function readRecord(blobs: BlobStore): Promise<DigestRecord> {
  const got = await blobs.getWithMetadata(DIGEST_KEY, { type: 'json' });
  if (!got) return { etag: null, exists: false, lastDigestAt: null, sentThrough: null };
  const data = (typeof got.data === 'object' && got.data !== null ? got.data : {}) as Record<string, unknown>;
  let etag = got.etag ?? null;
  // Netlify answers a read with the ETag; a store that does not (Netlify's local dev server) lists it.
  if (etag === null) {
    for await (const page of blobs.list({ prefix: DIGEST_KEY, paginate: true })) {
      etag = page.blobs.find((b) => b.key === DIGEST_KEY)?.etag ?? etag;
    }
  }
  return { etag, exists: true, lastDigestAt: finite(data.lastDigestAt), sentThrough: finite(data.sentThrough) };
}

/** Runs `fn` on each item, at most `limit` at a time; resolves when all have settled. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

export interface StorePlan {
  /** The newest key of each player kept, the newest first; at most MAX_ENTRIES. */
  current: Entry[];
  /** Keys to delete, in this order: past the day, a player's older keys, players over the cap. */
  drop: string[];
  /** Keys of players already in a digest (`sentThrough`): no run counts them again, so they go last. */
  covered: string[];
}

/** What the listing says, before any value is read. */
export function planStore(keys: string[], at: number, sentThrough: number | null, keepMs = KEEP_MS, maxEntries = MAX_ENTRIES): StorePlan {
  const entries = keys.map(parseKey).filter((e): e is Entry => e !== null);
  entries.sort((a, b) => b.minute - a.minute || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const seen = new Set<string>();
  const current: Entry[] = [];
  const expired: string[] = [];
  const stale: string[] = [];
  const over: string[] = [];
  const covered: string[] = [];
  for (const e of entries) {
    const older = seen.has(e.id);
    seen.add(e.id);
    if (at - minuteEnd(e.minute) > keepMs) expired.push(e.key);
    else if (older) stale.push(e.key);
    else if (sentThrough !== null && e.minute <= sentThrough) covered.push(e.key);
    else if (current.length >= maxEntries) over.push(e.key);
    else current.push(e);
  }
  // The oldest first in each group: they are the ones a cut listing would stop showing.
  return { current, drop: [...expired.reverse(), ...stale.reverse(), ...over.reverse()], covered: covered.reverse() };
}

export interface DigestDeps {
  blobs: BlobStore;
  emailer: Emailer;
  idleMs: number;
  now: number;
  log?: (msg: string) => void;
  limits?: Partial<SweepLimits>;
  /** The clock of the run's deadlines (tests give their own). */
  clock?: () => number;
}

/**
 * Emailer that first claims the digest in the store; when another run has
 * claimed it, it sends nothing. Its errors carry no message of the store's.
 */
class ClaimingEmailer implements Emailer {
  readonly enabled: boolean;
  lost = false;
  etag: string | null = null;

  constructor(
    private readonly inner: Emailer,
    private readonly claim: () => Promise<string | null>,
  ) {
    this.enabled = inner.enabled;
  }

  async send(subject: string, text: string): Promise<void> {
    let etag: string | null;
    try {
      etag = await this.claim();
    } catch (err) {
      throw new Error(err instanceof ClaimRefused ? err.message : `the digest record was not written (${kind(err)})`);
    }
    if (etag === null) {
      this.lost = true;
      throw new Error('another run claimed this digest');
    }
    this.etag = etag;
    await this.inner.send(subject, text);
  }
}

/** A claim the run refuses itself, with its own words. */
class ClaimRefused extends Error {}

interface Reads {
  exact: Map<string, { lastActivity: number; streak: number }>;
  corrupt: Set<string>;
  /** Why nothing may be sent this run, or null. */
  stop: string | null;
}

/**
 * Reads the values of the longest idle (to the minute: within one minute, by
 * key) until DIGEST_LINES are good, at most twice that many. A value that is
 * not the game's is dropped and the next player read instead.
 */
async function readLines(blobs: BlobStore, idle: Entry[]): Promise<Reads> {
  const exact = new Map<string, { lastActivity: number; streak: number }>();
  const corrupt = new Set<string>();
  let reads = 0;
  for (let i = 0; i < idle.length && exact.size < DIGEST_LINES; ) {
    const batch = idle.slice(i, i + DIGEST_LINES - exact.size);
    i += batch.length;
    reads += batch.length;
    if (reads > 2 * DIGEST_LINES) return { exact, corrupt, stop: 'too many players could not be read; nothing sent' };
    const got = await Promise.all(batch.map((e) => blobs.getWithMetadata(e.key, { type: 'json' })));
    for (const [j, e] of batch.entries()) {
      const g = got[j];
      if (!g) return { exact, corrupt, stop: 'the store changed during the run; the next run sends' };
      const v = (typeof g.data === 'object' && g.data !== null ? g.data : {}) as Record<string, unknown>;
      const lastActivity = finite(v.lastActivity);
      const streak = finite(v.streak);
      if (lastActivity !== null && streak !== null && Math.floor(lastActivity / MINUTE) === e.minute) {
        exact.set(e.key, { lastActivity, streak });
      } else {
        corrupt.add(e.key);
      }
    }
  }
  return { exact, corrupt, stop: null };
}

/**
 * One scheduled run: reads the store and sends the digest with the hub's
 * `sendDigest` (at most one per quarter-hour slot, only players who answered,
 * at most 20 lines, then how many more). A digest that was sent drops its
 * players (its record's `sentThrough` first, then their keys); a send that
 * fails keeps them for the next slot. Then it deletes what the store no longer
 * needs until `deleteByMs`. It does not reject. Returns the number of players
 * in the digest it sent.
 */
export async function runDigest(deps: DigestDeps): Promise<number> {
  const log = safeLog(deps.log);
  const limits = { ...LIMITS, ...deps.limits };
  const clock = deps.clock ?? Date.now;
  const started = clock();
  const since = () => clock() - started;
  try {
    if (!deps.emailer.enabled) return 0;
    if (!Number.isFinite(deps.idleMs) || deps.idleMs < 0) {
      log('idle digest: IDLE_MINUTES is not a number of minutes; nothing sent');
      return 0;
    }
    const { blobs, idleMs } = deps;
    // Who is idle: in whole minutes. The interval and the record: in the schedule's slots.
    const at = Math.floor(deps.now / MINUTE) * MINUTE;
    const slot = digestSlot(deps.now);
    const record = await readRecord(blobs);

    const keys: string[] = [];
    let cut = false;
    let pages = 0;
    for await (const page of blobs.list({ prefix: PREFIX, paginate: true })) {
      for (const b of page.blobs) keys.push(b.key);
      if (++pages >= limits.listPages || since() > limits.listByMs) {
        cut = true;
        break;
      }
    }
    if (cut) log(`idle digest: the listing stopped at ${keys.length} keys; players past them, the longest idle, are dropped unsent`);
    const plan = planStore(keys, at, record.sentThrough);

    // Idle for sure: written no later than idleMs before `at` (the newest key of the minute is the player's last).
    const idleThrough = Math.floor((at - idleMs + 1) / MINUTE) - 1;
    const idle = plan.current.filter((e) => e.minute <= idleThrough).sort((a, b) => a.minute - b.minute || (a.key < b.key ? -1 : 1));
    const reads = await readLines(blobs, idle);
    if (reads.stop) log(`idle digest: ${reads.stop}`);

    let sent = 0;
    let recorded = false;
    const sentKeys: string[] = [];
    if (!reads.stop) {
      const players = plan.current
        .filter((e) => !reads.corrupt.has(e.key))
        .map((e) => {
          const v = reads.exact.get(e.key);
          // A key not read counts as written at the end of its minute, so it is idle only if idle for sure.
          const a: Activity = { id: e.id, lastActivity: v ? v.lastActivity : minuteEnd(e.minute), streak: v ? v.streak : 0, emailed: false, answered: true };
          return { a, read: v !== undefined };
        })
        .sort((x, y) => x.a.lastActivity - y.a.lastActivity || Number(y.read) - Number(x.read))
        .map((x) => x.a);
      // The record holds the slot of the last attempt, and `at` is inside this run's slot, so sendDigest's
      // "15 minutes since the last" is "a later slot".
      const snapshot = new DigestSnapshot(players, record.lastDigestAt);
      const keyOf = new Map(plan.current.map((e) => [e.id, e.key]));

      const emailer = new ClaimingEmailer(deps.emailer, async () => {
        if (since() > limits.claimByMs) throw new ClaimRefused('the run is too late to send; the next slot sends');
        // Without the record's ETag no write can be sure to be the only one: send nothing (the players stay).
        if (record.exists && record.etag === null) throw new ClaimRefused('the digest record has no ETag');
        const value = { lastDigestAt: slot, sentThrough: record.sentThrough };
        const res = await blobs.setJSON(DIGEST_KEY, value, record.etag !== null ? { onlyIfMatch: record.etag } : { onlyIfNew: true });
        return res.modified ? (res.etag ?? '') : null;
      });
      sent = await sendDigest(snapshot, emailer, idleMs, at, (m) => {
        if (!emailer.lost) log(m);
      });
      if (emailer.lost) log('idle digest: another run sent this one');

      if (sent > 0) {
        // First, before anything optional: once this is written, the players just sent are in no later digest.
        try {
          const value = { lastDigestAt: slot, sentThrough: Math.max(idleThrough, record.sentThrough ?? idleThrough) };
          const res = await blobs.setJSON(DIGEST_KEY, value, emailer.etag ? { onlyIfMatch: emailer.etag } : {});
          recorded = res.modified;
          if (!recorded) log('idle digest: the record changed after the send; it was not written');
        } catch (err) {
          log(`idle digest: the record after the send was not written (${kind(err)})`);
        }
        for (const id of snapshot.emailed) {
          const key = keyOf.get(id);
          if (key) sentKeys.push(key);
        }
      }
    }

    // The keys that would be counted again come first; those the record covers, last.
    const remove = [...(recorded ? [] : sentKeys), ...plan.drop, ...reads.corrupt, ...plan.covered, ...(recorded ? sentKeys : [])];
    let failed = 0;
    let left = 0;
    await pool(remove, limits.concurrency, async (key) => {
      if (since() > limits.deleteByMs) {
        left++;
        return;
      }
      try {
        await blobs.delete(key);
      } catch {
        failed++;
      }
    });
    if (failed > 0 || left > 0) log(`idle digest: ${failed + left} key(s) not deleted; the next run goes on`);
    return sent;
  } catch (err) {
    log(`idle digest: the run failed (${kind(err)})`);
    return 0;
  }
}
