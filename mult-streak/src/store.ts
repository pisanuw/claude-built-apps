import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Tracks the last activity per anonymous player so we can email when someone
 * goes idle. This is the ONLY server-side state in the app (game state itself
 * lives in the cookie). It is intentionally a small JSON file, per the project
 * brief.
 *
 * Caveat (documented in the README): a file store persists only while the host
 * keeps the same disk. On Render's free tier that means it survives between
 * requests on a warm instance but resets on redeploy/spin-down. On serverless
 * (Netlify) it does not persist across invocations at all, which is why the
 * idle-email feature is supported on the Render deployment, not the Netlify one.
 *
 * Every request touches the store, so what a request costs here does not grow
 * with the number of players ever seen: players are kept in the order they
 * were last active (the longest idle first), at most `maxEntries` of them; a
 * player is dropped once emailed (a return makes a new entry) or after `keepMs`
 * without activity; and the file is written at most once every `writeDelayMs`,
 * not on each request.
 */

export interface Activity {
  id: string;
  lastActivity: number; // epoch ms
  streak: number;
  emailed: boolean; // whether we already emailed about this idle period
}

export interface ActivityStore {
  touch(id: string, streak: number, now: number): void;
  /** Ids idle for >= idleMs that have not yet been emailed. */
  idleUnnotified(idleMs: number, now: number): Activity[];
  markEmailed(id: string): void;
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
  protected readonly maxEntries: number;
  protected readonly keepMs: number;

  constructor(limits: StoreLimits = {}) {
    this.maxEntries = Math.max(1, limits.maxEntries ?? MAX_ENTRIES);
    this.keepMs = limits.keepMs ?? KEEP_MS;
  }

  touch(id: string, streak: number, now: number): void {
    this.map.delete(id);
    this.map.set(id, { id, lastActivity: now, streak, emailed: false });
    this.prune(now);
    this.persist();
  }

  /** Drops, from the front, the players past `keepMs` and those over `maxEntries`; it stops at the first one kept. */
  protected prune(now: number): void {
    for (const [id, a] of this.map) {
      if (this.map.size <= this.maxEntries && now - a.lastActivity <= this.keepMs) break;
      this.map.delete(id);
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
  markEmailed(id: string): void {
    if (this.map.delete(id)) this.persist();
  }

  all(): Activity[] {
    return [...this.map.values()];
  }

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

/**
 * File-backed store: loads on construction; a change is written (atomically)
 * at most `writeDelayMs` later, together with every other change made by then.
 * What changed in the last few seconds before the process ends is lost, as the
 * whole file is on a redeploy.
 */
export class FileActivityStore extends MemoryActivityStore {
  private readonly writeDelayMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(
    private readonly file: string,
    opts: StoreLimits & { writeDelayMs?: number } = {},
  ) {
    super(opts);
    this.writeDelayMs = opts.writeDelayMs ?? WRITE_DELAY_MS;
    this.load();
  }

  private load(): void {
    try {
      if (!existsSync(this.file)) return;
      const data: unknown = JSON.parse(readFileSync(this.file, 'utf8'));
      if (!Array.isArray(data)) return;
      // Players already emailed are not kept (markEmailed), and the most recent `maxEntries` are.
      const kept = data.filter(keptFromFile).sort((a, b) => a.lastActivity - b.lastActivity);
      for (const a of kept.slice(-this.maxEntries)) {
        this.map.delete(a.id);
        this.map.set(a.id, { id: a.id, lastActivity: a.lastActivity, streak: a.streak, emailed: false });
      }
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
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return;
    this.dirty = false;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.all()), 'utf8');
      renameSync(tmp, this.file); // atomic replace
    } catch {
      // Best-effort: a write failure must not break gameplay.
    }
  }
}
