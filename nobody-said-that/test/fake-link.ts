/**
 * A fake sign-in and account API for the page tests: like the live service, each request writes as the person signed
 * in when it is made, and the sign-in callback can be sent again for the same person (as the library does when a tab
 * becomes visible). Requests can be held or made to fail.
 */
import type { AccountApi, AdminAnswer, AdminUser, RecordAnswer, SolveRow } from '../src/lib/account-api';
import type { Solve } from '../src/core/progress';
import type { AuthLink, Person } from '../src/ui/account';

export const A: Person = { id: '00000000-0000-4000-8000-00000000000a', email: 'a@example.com' };
export const B: Person = { id: '00000000-0000-4000-8000-00000000000b', email: 'b@example.com' };

export const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A server: each person's rows, written as whoever is signed in when the request is made. */
export class FakeLink implements AuthLink {
  person: Person | null = null;
  rows = new Map<string, Map<string, SolveRow>>();
  touches: string[] = [];
  sent: { user: string; id: string; solve: Solve }[] = [];
  /** Set to make the next requests wait for a test's release, or fail. */
  hold: Promise<void> | null = null;
  recordAnswer: ((id: string) => RecordAnswer | null) | null = null;
  failReads = false;
  failTouch = false;
  failAdmin = false;
  adminHold: Promise<void> | null = null;
  adminCalls = 0;
  admins = new Set<string>();
  people: AdminUser[] = [];
  failExport = false;
  private callbacks = new Set<(p: Person | null) => void>();
  readonly api: AccountApi;

  constructor() {
    // The API's methods read the fake's fields at call time, as the live client reads its session.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const link = this;
    const mine = () => {
      const p = link.person;
      if (!p) throw new Error('signed out');
      if (!link.rows.has(p.id)) link.rows.set(p.id, new Map());
      return link.rows.get(p.id)!;
    };
    this.api = {
      async touch() {
        link.touches.push(link.person?.id ?? 'nobody');
        if (link.failTouch) throw new Error('down');
      },
      async record(id, solve) {
        const user = link.person!.id;
        link.sent.push({ user, id, solve });
        if (link.hold) await link.hold;
        const forced = link.recordAnswer?.(id);
        if (forced) return forced;
        // As the request's token says: the person who was signed in when it was sent.
        if (!link.rows.has(user)) link.rows.set(user, new Map());
        const rows = link.rows.get(user)!;
        const old = rows.get(id);
        if (!old || solve.lines < old.lines || (solve.lines === old.lines && solve.tries < old.tries)) rows.set(id, { case_id: id, ...solve, solved_at: '2026-12-27T10:00:00Z' });
        return { ok: true, row: rows.get(id)! };
      },
      async solves() {
        if (link.failReads) throw new Error('down');
        return [...mine().values()];
      },
      async person() {
        if (link.failExport) throw new Error('down');
        return { user_id: link.person!.id, first_seen: '2026-12-27T09:00:00Z', last_seen: '2026-12-27T10:00:00Z' };
      },
      async deleteSolves(user) {
        if (link.failReads) throw new Error('down');
        link.rows.get(user)?.clear();
      },
      async adminUsers(): Promise<AdminAnswer> {
        link.adminCalls++;
        if (link.adminHold) await link.adminHold;
        if (link.failAdmin) throw new Error('down');
        return link.admins.has(link.person?.id ?? '') ? { ok: true, users: link.people } : { ok: false };
      },
    };
  }
  subscribe(callback: (p: Person | null) => void) {
    this.callbacks.add(callback);
    queueMicrotask(() => callback(this.person));
    return () => this.callbacks.delete(callback);
  }
  deleteControl(_onDeleted: (message: string) => void): HTMLElement {
    return document.createElement('details');
  }
  /** The library's event: a sign-in, a sign-out, or the same person again (a tab made visible). */
  emit(p: Person | null) {
    this.person = p;
    for (const cb of this.callbacks) cb(p);
  }
}

