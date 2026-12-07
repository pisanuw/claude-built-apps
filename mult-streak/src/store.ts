import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Tracks the last activity per anonymous player so the owner gets a digest of
 * the players who stopped (email.ts, sendDigest). This is the ONLY server-side
 * state in the app (game state itself lives in the cookie). It is
 * intentionally a small JSON file, per the project brief.
 *
 * Caveat (documented in the README): a file store persists only while the host
 * keeps the same disk. On Render (backend-hub, always on) it survives between
 * requests and resets at each deploy. On serverless (Netlify) it does not
 * persist across invocations at all and there is no background sweep, so
 * mult-streak-edge's Netlify functions keep the players in Netlify Blobs and
 * send the digest from a scheduled function (mult-streak-edge/src/blobs.ts).
 *
 * Every request touches the store, so what a request costs here does not grow
 * with the number of players ever seen: players are kept in the order they
 * were last active (the longest idle first), at most `maxEntries` of them, and
 * over that the visitors who never answered go before the players who did; a
 * player is dropped once in a digest that was sent (a return makes a new
 * entry) or after `keepMs` without activity, also when the file is loaded; and
 * the file is written at most once every `writeDelayMs`, not on each request,
 * or at once with `flush()` (after each digest). The store also keeps when the
 * last digest was attempted, in the file.
 */

export interface Activity {
  id: string;
  lastActivity: number; // epoch ms
  streak: number;
  emailed: boolean; // whether we already emailed about this idle period
  /** Whether the player answered at least one problem since the entry began; only they are in a digest. */
  answered: boolean;
}

export interface ActivityStore {
  /** Records activity; `answered` when the request was an answer (it stays true for the entry). */
  touch(id: string, streak: number, now: number, answered?: boolean): void;
  /** Ids idle for >= idleMs that have not yet been emailed. */
  idleUnnotified(idleMs: number, now: number): Activity[];
  /** Drops the player; with `lastActivity`, only while the entry is still that one (a return since makes a new one). */
  markEmailed(id: string, lastActivity?: number): void;
  /** When the last digest was attempted (epoch ms), or null. */
  lastDigestAt(): number | null;
  setLastDigestAt(at: number): void;
  /** Writes what changed now, where the store has a file; it does not throw. */
  flush(): void;
  all(): Activity[];
}

/** At most this many players are kept; over it, the longest idle go first. */
export const MAX_ENTRIES = 10_000;
/** A player with no activity for this long is dropped, emailed or not. */
export const KEEP_MS = 24 * 60 * 60 * 1000;
/** The file store writes at most once in this time. */
export const WRITE_DELAY_MS = 5_000;

export interface StoreLimits {
  maxEntries?: number;
  keepMs?: number;
}

/** In-memory store, handy for tests and as the base for the file store. */
export class MemoryActivityStore implements ActivityStore {
  /** By last activity, the longest idle first: `touch` moves a player to the end. */
  protected map = new Map<string, Activity>();
  /** The ids in `map` of the visitors who never answered, in the same order: over the cap they go first. */
  protected visitors = new Set<string>();
  protected lastDigest: number | null = null;
  protected readonly maxEntries: number;
  protected readonly keepMs: number;

  constructor(limits: StoreLimits = {}) {
    this.maxEntries = Math.max(1, limits.maxEntries ?? MAX_ENTRIES);
    this.keepMs = limits.keepMs ?? KEEP_MS;
  }

  touch(id: string, streak: number, now: number, answered = false): void {
    const before = this.map.get(id);
    this.drop(id);
    this.put({ id, lastActivity: now, streak, emailed: false, answered: answered || before?.answered === true });
    this.prune(now);
    this.persist();
  }

  /** Adds an entry at the end (the most recent). */
  protected put(a: Activity): void {
    this.map.set(a.id, a);
    if (!a.answered) this.visitors.add(a.id);
  }

  protected drop(id: string): boolean {
    this.visitors.delete(id);
    return this.map.delete(id);
  }

  /**
   * Drops, from the front, the players past `keepMs` (it stops at the first one kept); then, while over
   * `maxEntries`, the longest idle visitor who never answered, and only when there is none the longest idle player.
   */
  protected prune(now: number): void {
    for (const [id, a] of this.map) {
      if (now - a.lastActivity <= this.keepMs) break;
      this.drop(id);
    }
    while (this.map.size > this.maxEntries) {
      const id = this.visitors.size > 0 ? this.visitors.values().next().value : this.map.keys().next().value;
      if (id === undefined) break;
      this.drop(id);
    }
  }

  idleUnnotified(idleMs: number, now: number): Activity[] {
    const out: Activity[] = [];
    for (const a of this.map.values()) {
      // The players after this one were active more recently still.
      if (now - a.lastActivity < idleMs) break;
      if (!a.emailed) out.push(a);
    }
    return out;
  }

  /** Emailed about this idle time: the player is dropped, and a return makes a new entry. */
  markEmailed(id: string, lastActivity?: number): void {
    const a = this.map.get(id);
    if (!a || (lastActivity !== undefined && a.lastActivity !== lastActivity)) return;
    this.drop(id);
    this.persist();
  }

  lastDigestAt(): number | null {
    return this.lastDigest;
  }

  setLastDigestAt(at: number): void {
    this.lastDigest = at;
    this.persist();
  }

  all(): Activity[] {
    return [...this.map.values()];
  }

  flush(): void {}

  protected persist(): void {}
}

/** A player from the file worth keeping: well formed, and not emailed yet. */
function keptFromFile(a: unknown): a is Activity {
  const x = a as Partial<Activity> | null;
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof x.id === 'string' &&
    typeof x.lastActivity === 'number' &&
    Number.isFinite(x.lastActivity) &&
    typeof x.streak === 'number' &&
    x.emailed !== true
  );
}

/** What the file holds: `{ lastDigestAt, players }`, or the list of players alone (the file before digests). */
interface FileData {
  lastDigestAt?: unknown;
  players?: unknown;
}

/**
 * File-backed store: loads on construction; a change is written (atomically)
 * at most `writeDelayMs` later, together with every other change made by then,
 * or at once with `flush()`. What changed in the last few seconds before the
 * process ends is lost, as the whole file is on a redeploy; a digest flushes,
 * so the digest and the players it dropped are never among those.
 */
export class FileActivityStore extends MemoryActivityStore {
  private readonly writeDelayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(
    private readonly file: string,
    opts: StoreLimits & { writeDelayMs?: number; now?: () => number } = {},
  ) {
    super(opts);
    this.writeDelayMs = opts.writeDelayMs ?? WRITE_DELAY_MS;
    this.load((opts.now ?? Date.now)());
  }

  private load(now: number): void {
    try {
      if (!existsSync(this.file)) return;
      const data = JSON.parse(readFileSync(this.file, 'utf8')) as unknown;
      const file: FileData = Array.isArray(data) ? { players: data } : ((data ?? {}) as FileData);
      if (typeof file.lastDigestAt === 'number' && Number.isFinite(file.lastDigestAt)) this.lastDigest = file.lastDigestAt;
      if (!Array.isArray(file.players)) return;
      // Players already emailed are not kept (markEmailed), nor those past `keepMs`; then the cap, as touch keeps it.
      const kept = file.players
        .filter(keptFromFile)
        .filter((a) => now - a.lastActivity <= this.keepMs)
        .sort((a, b) => a.lastActivity - b.lastActivity);
      for (const a of kept) {
        this.drop(a.id);
        this.put({ id: a.id, lastActivity: a.lastActivity, streak: a.streak, emailed: false, answered: a.answered === true });
      }
      this.prune(now);
    } catch {
      // Corrupt or unreadable file: start empty rather than crash.
    }
  }

  protected persist(): void {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), this.writeDelayMs);
    // A pending write never keeps the process alive.
    this.timer.unref?.();
  }

  /** Writes the file now if anything changed since the last write. It does not throw (it also runs in a timer). */
  override flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ lastDigestAt: this.lastDigest, players: this.all() }), 'utf8');
      renameSync(tmp, this.file); // atomic replace
    } catch {
      // Best-effort: a write failure must not break gameplay.
    }
  }
}
