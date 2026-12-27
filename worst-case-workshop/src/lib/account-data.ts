/**
 * A signed-in person's data in `app_worst_case_workshop` (SPEC section 5; AC-31 to AC-34, milestone 5), through the
 * Data API with the person's own token, so row level security keeps every call to their rows. Migration 0001 is
 * frozen: these calls use its tables, grants and functions as they are.
 *
 * - `arrangements`: list (newest first, at most 50), add (the database answers 23505 for one already saved and P0001
 *   `arrangement_limit` for a 51st), remove, and remove all.
 * - `visits`: `touch_visit()` writes it; the person reads it for the download and deletes it.
 * - `is_admin()` and `admin_users()` for the admin page.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CARDS, isArrangement } from '../core/arrangements';

/** The most arrangements one account keeps (0001's `arrangements_limit()`). */
export const ACCOUNT_LIMIT = 50;

export interface AccountRow {
  id: string;
  cards: number[];
  created_at: string;
}

/** What "Download my data" holds (AC-33). */
export interface PersonData {
  arrangements: { cards: number[]; created_at: string }[];
  visit: { first_seen: string; last_seen: string } | null;
}

/** One person on the admin page, as `admin_users()` answers (section 5). */
export interface AdminUser {
  email: string;
  display_name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  cards: number[][];
}

/** Why a save was refused: one the account already has, the 51st, or anything else. */
export type SaveRefusal = 'duplicate' | 'limit' | 'failed';

export class SaveError extends Error {
  constructor(readonly kind: SaveRefusal) {
    super(kind);
  }
}

/** Section 5, "What a save can answer": 23505 is a repeat; P0001 `arrangement_limit` the 51st; the rest a failure. */
export function refusalOf(error: unknown): SaveRefusal {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  if (e.code === '23505') return 'duplicate';
  if (e.code === 'P0001' && typeof e.message === 'string' && e.message.includes('arrangement_limit')) return 'limit';
  return 'failed';
}

export interface AccountData {
  list(): Promise<AccountRow[]>;
  /** Saves `cards`; `createdAt` keeps the date of a browser save copied over (AC-32). Throws a SaveError. */
  add(cards: number[], createdAt?: string): Promise<AccountRow>;
  remove(id: string): Promise<void>;
  touchVisit(): Promise<void>;
  exportData(): Promise<PersonData>;
  /** Deletes the person's arrangements, then their visit (AC-33); throws when either delete fails. */
  deleteAll(): Promise<void>;
  isAdmin(): Promise<boolean>;
  adminUsers(): Promise<AdminUser[]>;
}

/** The part of the app's client these calls use. */
export type DataClient = Pick<SupabaseClient, 'from' | 'rpc'>;

type Answer<T> = { data: T | null; error: unknown };

function must<T>(r: Answer<T>): T {
  if (r.error) throw r.error;
  return r.data as T;
}

const cardsOf = (value: unknown): number[] | null => {
  const cards = Array.isArray(value) ? value.map(Number) : null;
  return cards && isArrangement(cards, CARDS) ? cards : null;
};

export class SupabaseAccountData implements AccountData {
  constructor(
    private readonly client: DataClient,
    private readonly personId: string,
  ) {}

  async list(): Promise<AccountRow[]> {
    const rows = must(
      (await this.client
        .from('arrangements')
        .select('id,cards,created_at')
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .limit(ACCOUNT_LIMIT)) as Answer<{ id: string; cards: unknown; created_at: string }[]>,
    );
    return (rows ?? []).flatMap((r) => {
      const cards = cardsOf(r.cards);
      return cards ? [{ id: r.id, cards, created_at: r.created_at }] : [];
    });
  }

  async add(cards: number[], createdAt?: string): Promise<AccountRow> {
    const row: Record<string, unknown> = { cards };
    if (createdAt) row.created_at = createdAt;
    let r: Answer<{ id: string; cards: unknown; created_at: string }>;
    try {
      r = (await this.client.from('arrangements').insert(row).select('id,cards,created_at').single()) as typeof r;
    } catch {
      throw new SaveError('failed');
    }
    if (r.error || !r.data) throw new SaveError(refusalOf(r.error));
    return { id: r.data.id, cards: cardsOf(r.data.cards) ?? [...cards], created_at: r.data.created_at };
  }

  async remove(id: string): Promise<void> {
    must((await this.client.from('arrangements').delete().eq('id', id)) as Answer<unknown>);
  }

  async touchVisit(): Promise<void> {
    must((await this.client.rpc('touch_visit')) as Answer<unknown>);
  }

  async exportData(): Promise<PersonData> {
    const rows = must(
      (await this.client.from('arrangements').select('cards,created_at').order('created_at', { ascending: false }).limit(ACCOUNT_LIMIT)) as Answer<
        { cards: unknown; created_at: string }[]
      >,
    );
    const visits = must((await this.client.from('visits').select('first_seen,last_seen').limit(1)) as Answer<{ first_seen: string; last_seen: string }[]>);
    return {
      arrangements: (rows ?? []).flatMap((r) => {
        const cards = cardsOf(r.cards);
        return cards ? [{ cards, created_at: r.created_at }] : [];
      }),
      visit: visits?.[0] ? { first_seen: visits[0].first_seen, last_seen: visits[0].last_seen } : null,
    };
  }

  async deleteAll(): Promise<void> {
    // The Data API refuses a delete with no filter; the person's own id is what row level security allows anyway.
    must((await this.client.from('arrangements').delete().eq('user_id', this.personId)) as Answer<unknown>);
    must((await this.client.from('visits').delete().eq('user_id', this.personId)) as Answer<unknown>);
  }

  async isAdmin(): Promise<boolean> {
    return must((await this.client.rpc('is_admin')) as Answer<boolean>) === true;
  }

  async adminUsers(): Promise<AdminUser[]> {
    const value = must((await this.client.rpc('admin_users')) as Answer<{ users?: unknown }>);
    const users = Array.isArray(value?.users) ? (value.users as Record<string, unknown>[]) : [];
    return users.map((u) => ({
      email: typeof u.email === 'string' ? u.email : '',
      display_name: typeof u.display_name === 'string' ? u.display_name : null,
      first_seen: typeof u.first_seen === 'string' ? u.first_seen : null,
      last_seen: typeof u.last_seen === 'string' ? u.last_seen : null,
      cards: Array.isArray(u.cards)
        ? (u.cards as unknown[]).flatMap((c) => {
            const v = cardsOf(c);
            return v ? [v] : [];
          })
        : [],
    }));
  }
}

/** A call made for one person while this tab's session is someone else's (or nobody's): it is not sent (R5.1-1). */
export class SessionMoved extends Error {
  constructor() {
    super('session_moved');
    this.name = 'SessionMoved';
  }
}

/**
 * Wraps a person's data so that every call first waits until this tab's client holds that person's session (brick-
 * by-constraint's waitForSession): another tab's sign-in can be heard before the client has the new session, and a
 * call made then would go out with the last person's token. The check runs before every call, not once per person,
 * because the page's one client follows whoever is signed in now: a loop that started for A must not go on as B
 * (R5.1-1). When the session is not the person's after `tries` checks, the call throws SessionMoved instead of going
 * on. src/lib/person-client.ts then holds each request to the same person's token as it is sent.
 */
export function waitForSession<T extends object>(
  data: T,
  personId: string,
  sessionUser: () => Promise<string | null>,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  tries = 20,
): T {
  const until = async (): Promise<void> => {
    for (let i = 0; i < tries; i += 1) {
      if ((await sessionUser().catch(() => null)) === personId) return;
      await pause(50);
    }
    throw new SessionMoved();
  };
  return new Proxy(data, {
    get(target, k) {
      const f = (target as Record<string | symbol, unknown>)[k];
      if (typeof f !== 'function') return f;
      return async (...a: unknown[]) => {
        await until();
        return (f as (...x: unknown[]) => unknown).apply(target, a);
      };
    },
  });
}
