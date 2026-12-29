/**
 * A fake of the page's account link for page tests (milestone 4): an in-memory database kept per person, the
 * sign-in library's person events, and the Data API. Each call names its person and acts as the person whose token
 * goes with it, chosen as src/signin.ts's `sessionTokens` chooses (D-81): the stored session when it is that person's,
 * else the session the last event carried when it is theirs, else none, and the call fails unsent. The stored session
 * and the last event are the same person unless a test moves one alone (`storeOnly`, `tellOnly`), as another tab's
 * sign-in does in either order (RTR-1). Calls can be made to fail, or held until a test lets them go, to probe the
 * states in between (loading, a change of person while an answer is on its way).
 */
import { vi } from 'vitest';
import { MAX_LIST } from '../src/core/list';
import { AccountError, NO_SESSION, type AccountApi, type AdminRow, type MyData } from '../src/lib/patterns-api';
import type { AccountLink, Person } from '../src/ui/app';

export const ANN: Person = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
export const BOB: Person = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };

type Method = keyof AccountApi;

interface Row {
  patterns: Map<string, string>;
  visit: { first_seen: string; last_seen: string } | null;
}

export function fakeAccount() {
  const db = new Map<string, Row>();
  const admins = new Set<string>();
  /** The session in the client's storage now. */
  let me: Person | null = null;
  /** The person the last sign-in event carried. */
  let told: Person | null = null;
  const listeners: ((p: Person | null) => void)[] = [];
  /** Every call, as "method person", the person being the one whose token it went with ("anon": none, not sent). */
  const calls: string[] = [];
  const failing = new Set<Method>();
  const holding = new Set<Method>();
  const held: { method: Method; go: () => void }[] = [];
  let clock = Date.parse('2026-12-27T10:00:00Z');

  const row = (id: string): Row => {
    if (!db.has(id)) db.set(id, { patterns: new Map(), visit: null });
    return db.get(id)!;
  };
  /** The person whose token a call for `user` carries: as `sessionTokens`, when the call is made. */
  const tokenFor = (user: string): string | null => (me?.id === user ? user : told?.id === user ? user : null);
  /** Runs `work` as the person whose token the call for `user` carries, after a hold if any. */
  const call = async <T>(method: Method, user: string, work: (who: string) => T): Promise<T> => {
    const who = tokenFor(user);
    calls.push(`${method} ${who ?? 'anon'}`);
    if (holding.has(method)) await new Promise<void>((go) => held.push({ method, go }));
    else await Promise.resolve();
    if (failing.has(method)) throw new Error(`${method} failed`);
    if (!who) throw new AccountError(`${method}: ${NO_SESSION}`);
    return work(who);
  };

  const api: AccountApi = {
    load: (user) => call('load', user, (who) => [...row(who).patterns.keys()]),
    save: (user, forms) =>
      call('save', user, (who) => {
        // As 0001's insert policy: a row naming another person than the token's is refused.
        if (user !== who) throw new Error('42501 new row violates row-level security policy');
        const r = row(who);
        const fresh = [...new Set(forms)].filter((f) => !r.patterns.has(f));
        if (r.patterns.size + fresh.length > MAX_LIST) return 'full' as const;
        for (const f of fresh) r.patterns.set(f, new Date((clock += 1000)).toISOString());
        return 'saved' as const;
      }),
    remove: (user, form) =>
      call('remove', user, (who) => {
        row(who).patterns.delete(form);
      }),
    touchVisit: (user) =>
      call('touchVisit', user, (who) => {
        const r = row(who);
        const now = new Date(clock).toISOString();
        r.visit = r.visit ? { ...r.visit, last_seen: now } : { first_seen: now, last_seen: now };
      }),
    myData: (user) =>
      call('myData', user, (who): MyData => {
        const r = row(who);
        return { patterns: [...r.patterns].map(([pattern, created_at]) => ({ pattern, created_at })), first_seen: r.visit?.first_seen ?? null, last_seen: r.visit?.last_seen ?? null };
      }),
    deleteMyData: (user) =>
      call('deleteMyData', user, (who) => {
        const r = row(who);
        const n = r.patterns.size;
        r.patterns.clear();
        r.visit = null;
        return n;
      }),
    isAdmin: (user) => call('isAdmin', user, (who) => admins.has(who)),
    adminUsers: (user) =>
      call('adminUsers', user, (who): AdminRow[] => {
        if (!admins.has(who)) throw new Error('42501 admins only');
        return [...db].map(([id, r]) => ({ email: id === ANN.id ? ANN.email : id === BOB.id ? BOB.email : null, name: null, first_seen: r.visit?.first_seen ?? null, last_seen: r.visit?.last_seen ?? null, patterns: r.patterns.size }));
      }),
  };

  const deleteAccount = vi.fn((onDone: (message: string) => void) => {
    const box = document.createElement('details');
    box.className = 'hw-account-delete';
    const summary = document.createElement('summary');
    summary.textContent = 'Delete my account';
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = 'Delete my account now';
    go.addEventListener('click', () => {
      if (me) db.delete(me.id);
      setPerson(null);
      onDone('Your account is deleted.');
    });
    box.append(summary, go);
    return box;
  });

  /** The library's event about `p`, which carries p's session; the page hears it. */
  const tell = (p: Person | null) => {
    told = p;
    for (const l of listeners) l(p);
  };
  const setPerson = (p: Person | null) => {
    me = p;
    tell(p);
  };

  const link: AccountLink = {
    api,
    subscribe(cb) {
      listeners.push(cb);
      told = me;
      cb(me);
      return () => listeners.splice(listeners.indexOf(cb), 1);
    },
    deleteAccount,
  };

  return {
    link,
    db,
    admins,
    calls,
    failing,
    holding,
    deleteAccount,
    /** The forms saved for a person, sorted. */
    saved: (p: Person) => [...row(p.id).patterns.keys()].sort(),
    /** Signs a person in (or out, with null), as the library's events do. */
    signIn: (p: Person | null) => setPerson(p),
    /** Another tab's sign-in reaching this tab's storage only: the event has not come yet (or never will). */
    storeOnly: (p: Person | null) => {
      me = p;
    },
    /** The session the last event carried is gone (it expired), and the page is not told. */
    dropCarried: () => {
      told = null;
    },
    /** The library's event about `p` before this tab's storage has changed (the broadcast first). */
    tellOnly: (p: Person | null) => tell(p),
    /** The same person again, as the library says SIGNED_IN when the tab is shown. */
    again: () => setPerson(me),
    /** Sets the person before the page subscribes (a stored session on load). */
    startAs: (p: Person | null) => {
      me = p;
    },
    /** Lets the held calls of `method` (all, by default) go, in order. */
    release: (method?: Method) => {
      for (const h of held.filter((x) => !method || x.method === method)) {
        held.splice(held.indexOf(h), 1);
        h.go();
      }
    },
    heldCount: () => held.length,
  };
}
