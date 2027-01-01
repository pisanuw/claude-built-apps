/**
 * A fake sign-in and account API for the page tests. Like the live service, each request writes as the person its
 * token names, and the token is chosen by the page's own rule (src/signin.ts, `sessionTokens`): the session in this
 * browser's storage when it is the person the request is for, else the session the last sign-in event carried (with
 * no session in storage, once the storage shows it: `catchUpEnds` ends the wait, R5.F-1). The
 * storage and the event are kept apart (`stored`, `announce`, `store`), as another tab's sign-in changes them apart
 * (R5.3-1). The sign-in callback can be sent again for the same person (as the library does when a tab becomes
 * visible). Requests can be held or made to fail.
 */
import type { AccountApi, AdminAnswer, AdminUser, RecordAnswer, SolveRow } from '../src/lib/account-api';
import type { Solve } from '../src/core/progress';
import { sessionTokens, type TokenSession } from '../src/signin';
import type { AuthLink, Person } from '../src/ui/account';

export const A: Person = { id: '00000000-0000-4000-8000-00000000000a', email: 'a@example.com' };
export const B: Person = { id: '00000000-0000-4000-8000-00000000000b', email: 'b@example.com' };

export const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A session for `p` whose token names `p`. */
export const sessionOf = (p: Person | null): TokenSession | null => (p ? { access_token: `token:${p.id}`, user: { id: p.id } } : null);

/** A server: each person's rows, written as the person each request's token names. */
export class FakeLink implements AuthLink {
  /** The person the library last told the page about. */
  announced: Person | null = null;
  /** The person whose session this browser's storage holds; another tab can change it alone (`store`). */
  stored: Person | null = null;
  rows = new Map<string, Map<string, SolveRow>>();
  /** Who each `touch_person` ran as ("nobody" when it had no token). */
  touches: string[] = [];
  /** Each `record_solve`, with the person its token named ("nobody": not sent). */
  sent: { user: string; id: string; solve: Solve }[] = [];
  /** Set to make the next requests wait for a test's release, or fail. */
  hold: Promise<void> | null = null;
  recordAnswer: ((id: string) => RecordAnswer | null) | null = null;
  failReads = false;
  failTouch = false;
  failAdmin = false;
  adminHold: Promise<void> | null = null;
  /** Holds a deletion's answer: its request has left, with the token it had then. */
  deleteHold: Promise<void> | null = null;
  adminCalls = 0;
  admins = new Set<string>();
  people: AdminUser[] = [];
  failExport = false;
  private callbacks = new Set<(p: Person | null) => void>();
  /** Requests waiting for the storage to show the session an event carried (src/signin.ts, R5.F-1). */
  private looks = new Set<(more: boolean) => void>();
  /** How many times a waiting request was told to look at the storage again. */
  lookedAgain = 0;
  /** The page's own token rule (src/signin.ts); a waiting request looks again when this tab's storage changes. */
  readonly tokens = sessionTokens(
    async () => sessionOf(this.stored),
    () => () => new Promise<boolean>((resolve) => this.looks.add(resolve)),
  );
  readonly api: AccountApi;

  /** The person signed in in this tab: in storage and announced (before the page subscribes). */
  get person(): Person | null {
    return this.announced;
  }
  set person(p: Person | null) {
    this.stored = p;
    this.announced = p;
    this.wake(true);
  }

  constructor() {
    // The API's methods read the fake's fields at call time, as the live client reads its session.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const link = this;
    /** The person the request's token names, or null when the page had no token for `user`. */
    const as = async (user: string): Promise<string | null> => {
      const token = await link.tokens.tokenFor(user);
      return token ? token.slice('token:'.length) : null;
    };
    const rowsOf = (who: string) => {
      if (!link.rows.has(who)) link.rows.set(who, new Map());
      return link.rows.get(who)!;
    };
    this.api = {
      async touch(user) {
        link.touches.push((await as(user)) ?? 'nobody');
        if (link.failTouch) throw new Error('down');
      },
      async record(user, id, solve) {
        const who = await as(user);
        link.sent.push({ user: who ?? 'nobody', id, solve });
        if (!who) return { ok: false, invalid: false };
        if (link.hold) await link.hold;
        const forced = link.recordAnswer?.(id);
        if (forced) return forced;
        // As the request's token says.
        const rows = rowsOf(who);
        const old = rows.get(id);
        if (!old || solve.lines < old.lines || (solve.lines === old.lines && solve.tries < old.tries)) rows.set(id, { case_id: id, ...solve, solved_at: '2026-12-27T10:00:00Z' });
        return { ok: true, row: rows.get(id)! };
      },
      async solves(user) {
        const who = await as(user);
        if (link.failReads || !who) throw new Error('down');
        return [...rowsOf(who).values()];
      },
      async person(user) {
        const who = await as(user);
        if (link.failExport || !who) throw new Error('down');
        return { user_id: who, first_seen: '2026-12-27T09:00:00Z', last_seen: '2026-12-27T10:00:00Z' };
      },
      async deleteSolves(user) {
        const who = await as(user);
        if (link.deleteHold) await link.deleteHold;
        if (link.failReads || !who) throw new Error('down');
        // Row level security: only the token's own rows.
        if (who === user) link.rows.get(user)?.clear();
      },
      async adminUsers(user): Promise<AdminAnswer> {
        link.adminCalls++;
        const who = await as(user);
        if (link.adminHold) await link.adminHold;
        if (link.failAdmin || !who) throw new Error('down');
        return link.admins.has(who) ? { ok: true, users: link.people } : { ok: false };
      },
    };
  }
  subscribe(callback: (p: Person | null) => void) {
    this.callbacks.add(callback);
    queueMicrotask(() => {
      this.tokens.carry(sessionOf(this.announced));
      callback(this.announced);
    });
    return () => this.callbacks.delete(callback);
  }
  deleteControl(_onDeleted: (message: string) => void, _personId: string): HTMLElement {
    return document.createElement('details');
  }
  /** A sign-in or sign-out in this tab: the storage changes, then the library's event (or the same person again). */
  emit(p: Person | null) {
    this.stored = p;
    this.wake(true);
    this.announce(p);
  }
  /** The library's event alone, with the session it carries: another tab's broadcast before this tab's storage shows it. */
  announce(p: Person | null) {
    this.announced = p;
    this.tokens.carry(sessionOf(p));
    for (const cb of this.callbacks) cb(p);
  }
  /** The storage alone: another tab stored a session, and its broadcast has not arrived here yet. */
  store(p: Person | null) {
    this.stored = p;
    this.wake(true);
  }
  /** The time a request may wait for the storage to show its session runs out (src/signin.ts, STORAGE_CATCH_UP_MS). */
  catchUpEnds() {
    this.wake(false);
  }
  /** The requests waiting for the storage look again (`more`), or stop. */
  private wake(more: boolean) {
    const waiting = [...this.looks];
    this.looks.clear();
    if (more) this.lookedAgain += waiting.length;
    for (const resolve of waiting) resolve(more);
  }
}
