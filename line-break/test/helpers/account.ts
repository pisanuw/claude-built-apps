/**
 * A fake account for the page tests: one `FakeServer` holds every person's rows (so two devices can share it, AC-49),
 * and `server.as(() => userId)` is a device's AccountApi, acting as whoever that device has signed in. Calls can be
 * made to fail (`fail`), or held until the test lets them go (`hold`), for AC-50's and AC-52's steps.
 */
import type { AccountApi, AdminStats, AdminUser, DeleteCounts } from '../../src/lib/account-api';
import { AccountError } from '../../src/lib/account-api';
import type { ProgressRow } from '../../src/core/sync';

type Call = 'touch' | 'load' | 'save' | 'rule' | 'export' | 'delete' | 'adminUsers' | 'adminStats';

export class FakeServer {
  readonly rows = new Map<string, Map<string, ProgressRow>>();
  readonly rules = new Map<string, string>();
  readonly touches: string[] = [];
  readonly saves: { userId: string; asWho: string | null; rows: ProgressRow[] }[] = [];
  readonly calls: Call[] = [];
  readonly admins = new Set<string>();
  users: AdminUser[] = [];
  /** The classes the signed-in person owns, which "Delete my data" deletes; `onDeleteClasses` runs then (M6-O2). */
  ownedClasses = 0;
  onDeleteClasses: () => void = () => undefined;
  stats: Omit<AdminStats, never> = { keys: [], other_keys: 0, other_rows: 0, total_rows: 0, class_rows: 0, today_rows: 0, classes: 0, members: 0 };
  /** Calls that fail as an unreachable database does. */
  readonly fail = new Set<Call>();
  /** Calls held until `release`. */
  readonly hold = new Set<Call>();
  private held: (() => void)[] = [];

  rowsOf(userId: string): ProgressRow[] {
    return [...(this.rows.get(userId)?.values() ?? [])];
  }

  /** Lets every held call go on. */
  release(): void {
    const h = this.held;
    this.held = [];
    for (const go of h) go();
  }

  /** Lets only the newest held call go on. */
  releaseNewest(): void {
    this.held.pop()?.();
  }

  get waiting(): number {
    return this.held.length;
  }

  private async step(call: Call): Promise<void> {
    this.calls.push(call);
    if (this.hold.has(call)) await new Promise<void>((r) => this.held.push(r));
    if (this.fail.has(call)) throw new AccountError(`${call}: could not reach the database`);
  }

  /** A device's account calls, made as whoever `who()` names at the moment of each call (as a token is). */
  as(who: () => string | null): AccountApi {
    const signedIn = () => {
      const id = who();
      if (!id) throw new AccountError('not signed in');
      return id;
    };
    return {
      touch: async () => {
        await this.step('touch');
        this.touches.push(signedIn());
      },
      loadProgress: async (userId) => {
        await this.step('load');
        // Row level security: only the token's own rows.
        return who() === userId ? this.rowsOf(userId).map((r) => ({ ...r })) : [];
      },
      saveProgress: async (userId, rows) => {
        await this.step('save');
        const asWho = who();
        this.saves.push({ userId, asWho, rows: rows.map((r) => ({ ...r })) });
        if (asWho !== userId) throw new AccountError('progress: new row violates row-level security policy');
        const mine = this.rows.get(userId) ?? new Map<string, ProgressRow>();
        for (const r of rows) mine.set(r.level_id, { ...r });
        this.rows.set(userId, mine);
      },
      saveRule: async (userId, source) => {
        await this.step('rule');
        if (who() !== userId) throw new AccountError('rules: refused');
        this.rules.set(userId, source);
      },
      exportData: async () => {
        await this.step('export');
        const id = signedIn();
        return { ok: true, format: 'line-break-export-1', person: { first_seen: '2026-12-01T00:00:00Z', last_seen: '2026-12-28T00:00:00Z' }, progress: this.rowsOf(id), rule: null, classes: [] };
      },
      deleteData: async (): Promise<DeleteCounts> => {
        // The request carries the token of whoever is signed in when it is sent, not when it is answered. A request
        // sent with no one signed in is still a request sent (R3.3-1's test counts it).
        const id = who();
        await this.step('delete');
        if (!id) throw new AccountError('not signed in');
        const progress = this.rowsOf(id).length;
        const rules = this.rules.has(id) ? 1 : 0;
        this.rows.delete(id);
        this.rules.delete(id);
        const classes = this.ownedClasses;
        if (classes) this.onDeleteClasses();
        this.ownedClasses = 0;
        return { progress, rules, classes };
      },
      adminUsers: async () => {
        await this.step('adminUsers');
        return this.admins.has(signedIn()) ? this.users : 'not_admin';
      },
      adminStats: async () => {
        await this.step('adminStats');
        return this.admins.has(signedIn()) ? this.stats : 'not_admin';
      },
    };
  }
}
