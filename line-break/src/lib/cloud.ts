/**
 * Whose progress the page shows, and keeping a signed-in person's progress in their account (AC-49 to AC-53).
 *
 * The device keeps one copy for the signed-out visitor (`line-break:progress`) and one for each signed-in person
 * (`line-break:progress:u:<user id>`); the page reads and writes the copy of whoever is signed in now. On a change of
 * person (D-62):
 * - into a person P (a sign-in, or a page load with P's session): the signed-out copy is merged into P's copy and
 *   emptied (AC-49), `touch_person` is called (AC-48), and P's copy is synced with the account;
 * - out of P (a sign-out, or another person signing in): P's copy and any save of P's still waiting are removed, and
 *   the device id is renewed with the first answers that went with the copy (R1b.1-3), so nothing of P's reaches the
 *   next visitor or the next person (AC-50);
 * - a repeated event for the person already shown changes nothing.
 *
 * A sync reads the account's rows, keeps the better best of each level on both sides, and writes the levels the
 * account lacks or has worse, with `updated_at` (AC-49, R1a.T-2). When that write fails, the levels are noted as
 * waiting with the person's user id (`line-break:pending`, AC-52) and the page says so; the next successful write
 * takes them. A waiting note of anyone but the person signed in when it is read is dropped, never merged.
 */
import { emptyProgress, type Progress } from '../core/progress';
import { markSaved, mergeLocal, reconcile } from '../core/sync';
import type { AccountApi, DeleteCounts } from './account-api';
import type { Device } from './device';
import type { Store } from './store';

export interface Person {
  readonly id: string;
  readonly email: string | null;
  /** The sign-in's name (`user_metadata.full_name`), or null (AC-53's file says "none"). */
  readonly name?: string | null;
}

export const PENDING_KEY = 'line-break:pending';

/** Levels saved on this device for a person but not yet in their account (AC-52). */
export interface Pending {
  readonly userId: string;
  readonly levels: readonly string[];
}

export interface PendingStore {
  read(): Pending | null;
  write(p: Pending | null): void;
}

export function localPending(storage: () => Storage | null = () => window.localStorage): PendingStore {
  return {
    read() {
      try {
        const raw = JSON.parse(storage()?.getItem(PENDING_KEY) ?? 'null') as Partial<Pending> | null;
        if (raw && typeof raw.userId === 'string' && Array.isArray(raw.levels) && raw.levels.every((l) => typeof l === 'string'))
          return { userId: raw.userId, levels: raw.levels };
      } catch {
        // Unreadable: nothing is waiting.
      }
      return null;
    },
    write(p) {
      try {
        const s = storage();
        if (!s) return;
        if (p) s.setItem(PENDING_KEY, JSON.stringify(p));
        else s.removeItem(PENDING_KEY);
      } catch {
        // Storage is blocked: the waiting levels are kept for this page only, by the status line.
      }
    },
  };
}

/** idle: nothing to say; syncing: a read or write is out; failed: the last write did not reach the account. */
export type SyncStatus = 'idle' | 'syncing' | 'failed';

/** person: whose copy the page shows changed; known: the sign-in state arrived, nobody signed in; progress: the copy changed; status: the sync line. */
export type CloudEvent = 'person' | 'known' | 'progress' | 'status';

export interface CloudDeps {
  readonly anon: Store;
  readonly storeFor: (userId: string) => Store;
  readonly pending: PendingStore;
  readonly account: AccountApi | null;
  readonly device: Device;
}

export class Cloud {
  private current: Person | null = null;
  private known = false;
  private state: SyncStatus = 'idle';
  private gen = 0;
  private deleting = false;
  /** A sync was asked for while the delete was out. */
  private wanted = false;
  /** Every sync in progress, which a delete waits for: an older one's write can still be out (R3.3-3, D-97). */
  private readonly running = new Set<Promise<void>>();
  private personStore: Store | null = null;
  private readonly stores = new Map<string, Store>();
  private readonly listeners = new Set<(e: CloudEvent) => void>();

  constructor(private readonly deps: CloudDeps) {}

  get account(): AccountApi | null {
    return this.deps.account;
  }

  /** The person signed in now, or null. */
  person(): Person | null {
    return this.current;
  }

  /** Whether the sign-in state is known yet (it arrives just after the page loads). */
  isKnown(): boolean {
    return this.known;
  }

  status(): SyncStatus {
    return this.state;
  }

  /** The copy the page reads and writes now. */
  store(): Store {
    return this.personStore ?? this.deps.anon;
  }

  /** One store a person, so the page's own copy (used while storage is blocked) is the same for every caller. */
  private storeOf(userId: string): Store {
    let s = this.stores.get(userId);
    if (!s) {
      s = this.deps.storeFor(userId);
      this.stores.set(userId, s);
    }
    return s;
  }

  on(listener: (e: CloudEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: CloudEvent): void {
    for (const l of [...this.listeners]) l(e);
  }

  private setStatus(s: SyncStatus): void {
    if (s === this.state) return;
    this.state = s;
    this.emit('status');
  }

  /**
   * The sign-in state now (from onAuth). Returns whether the person changed, so the page draws again; a repeated
   * event for the same person returns false and clears nothing (AC-50).
   */
  setPerson(next: Person | null): boolean {
    const prev = this.current;
    const wasKnown = this.known;
    if ((prev?.id ?? null) === (next?.id ?? null)) {
      if (next && prev && (next.email !== prev.email || (next.name ?? null) !== (prev.name ?? null))) this.current = next;
      if (wasKnown) return false;
      this.known = true;
      // The first state, nobody signed in: a save still waiting from an earlier page is nobody's now (AC-52).
      if (this.deps.pending.read()) this.deps.pending.write(null);
      this.emit('known');
      return false;
    }
    this.gen += 1;
    const waiting = this.deps.pending.read();
    if (waiting && waiting.userId !== next?.id) this.deps.pending.write(null);
    if (prev) {
      this.storeOf(prev.id).remove();
      this.stores.delete(prev.id);
      this.deps.device.renew();
    }
    this.current = next;
    this.known = true;
    this.personStore = next ? this.storeOf(next.id) : null;
    this.state = 'idle';
    if (next) {
      const signedOut = this.deps.anon.load().progress;
      const store = this.personStore as Store;
      store.update((mine) => mergeLocal(mine, signedOut));
      this.deps.anon.remove();
      void this.deps.account?.touch().catch(() => undefined);
    }
    this.emit('person');
    if (next) void this.sync();
    return true;
  }

  /**
   * Reads the account, takes in its better bests, and writes the levels it lacks or has worse (with any that were
   * waiting). Results that come back after the person changed are dropped.
   */
  async sync(): Promise<void> {
    // No sync starts while "Delete my data" is out: its rows must not be written back (R3.1-1). One asked for then
    // runs once the delete has answered (R3.2-4 a, D-91).
    if (this.deleting) {
      this.wanted = true;
      return;
    }
    const run = this.syncNow();
    this.running.add(run);
    try {
      await run;
    } finally {
      this.running.delete(run);
    }
  }

  private async syncNow(): Promise<void> {
    const person = this.current;
    const account = this.deps.account;
    if (!person || !account) return;
    const gen = ++this.gen;
    const live = () => gen === this.gen && this.current?.id === person.id;
    const store = this.storeOf(person.id);
    this.setStatus('syncing');
    // Until the account answers, every best on the device may be missing there.
    let toWrite = Object.entries(store.load().progress.levels).filter(([, p]) => p.best).map(([id]) => id);
    try {
      const rows = await account.loadProgress(person.id);
      if (!live()) return;
      let writes: ReturnType<typeof reconcile>['writes'] = [];
      let changed = false;
      store.update((p) => {
        const r = reconcile(p, rows);
        writes = r.writes;
        changed = r.progress !== null;
        return r.progress;
      });
      if (changed) this.emit('progress');
      toWrite = writes.map((r) => r.level_id);
      if (writes.length > 0) await account.saveProgress(person.id, writes);
      if (!live()) return;
      const written = writes;
      store.update((p) => markSaved(p, written));
      this.deps.pending.write(null);
      this.setStatus('idle');
    } catch {
      if (!live()) return;
      const before = this.deps.pending.read();
      const levels = [...new Set([...(before?.userId === person.id ? before.levels : []), ...toWrite])].sort();
      this.deps.pending.write({ userId: person.id, levels });
      this.setStatus('failed');
    }
  }

  /** "Clear it" on `#/me`, signed out: the signed-out copy goes, and the device id with it (R1b.1-3). */
  clearDevice(): void {
    this.deps.anon.remove();
    this.deps.device.renew();
    this.emit('progress');
  }

  /**
   * "Delete my data" (AC-53): the account's progress, rule and classes, then the device's copy and any waiting save,
   * for `pressedBy`, the person of the screen where it was pressed, and only while that person is still signed in.
   * Throws when the account could not be reached; the device's copy is then left as it was.
   */
  async deleteData(pressedBy: Person | null): Promise<DeleteCounts> {
    // The person who pressed it, required (RC.1-1): a caller that waits before calling (the rule's keeper, R5.1-7)
    // passes the person of the screen, so a change of person during its wait is caught by the check below too (D-95
    // kept through m5, 663a71c). No default of the person now: that would bring back the gap for such a caller.
    const person = pressedBy;
    const account = this.deps.account;
    if (!person || !account) throw new Error('not signed in');
    // Before the await: a sync still reading must not write its rows after the delete (R3.1-1 b).
    this.gen += 1;
    this.deleting = true;
    this.wanted = false;
    let counts: DeleteCounts;
    try {
      // A sync whose write is already out lands before the delete, not after it (R3.2-4 b), also an older one whose
      // write is still out after a newer sync has finished (R3.3-3).
      await Promise.all([...this.running].map((run) => run.catch(() => undefined)));
      // The person may have changed while the delete waited (another tab's sign-in or sign-out): the request would
      // carry the new person's token and delete their data. It goes only for the person who pressed it, checked in
      // the same turn as the request is made (R3.3-1, D-95).
      if (this.current?.id !== person.id) throw new Error('the person changed before the delete was sent');
      counts = await account.deleteData();
    } catch (e) {
      // Nothing was deleted: the sync that was dropped runs again.
      this.deleting = false;
      this.wanted = false;
      void this.sync();
      throw e;
    }
    this.deleting = false;
    this.gen += 1;
    this.deps.pending.write(null);
    if (this.current?.id === person.id) this.storeOf(person.id).save(emptyProgress());
    this.deps.anon.remove();
    this.deps.device.renew();
    this.state = 'idle';
    this.emit('progress');
    this.emit('status');
    if (this.wanted) {
      this.wanted = false;
      void this.sync();
    }
    return counts;
  }

  /** The progress the page shows now. */
  progress(): Progress {
    return this.store().load().progress;
  }
}
