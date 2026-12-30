/**
 * Fakes for milestone 5's page tests: a memory stand-in for the account data that keeps section 5's rules (a repeat
 * answers "duplicate", a 51st "limit", each person sees only their own rows, `admin_users()` refuses a non-admin), with
 * switches to make any call fail or wait; and the account hooks the page takes from src/account-boot.ts, with a person
 * the test changes. test/account-data.test.ts runs the same cases on this fake and on the real calls over PGlite, so
 * the two cannot drift.
 */
import { SaveError, type AccountData, type AccountRow, type AdminUser, type PersonData } from '../src/lib/account-data';
import type { AccountHooks, Person } from '../src/ui/app';

export type Method = keyof AccountData;

export class World {
  rows = new Map<string, AccountRow[]>();
  visits = new Map<string, { first_seen: string; last_seen: string }>();
  admins = new Set<string>();
  emails = new Map<string, string>();
  names = new Map<string, string>();
  /** Every call made, as "person method". */
  calls: string[] = [];
  /** Methods that fail (throw) for anyone until removed. */
  failing = new Set<Method>();
  /** Calls held until the test releases them: each `hold` makes the next call of that method wait. */
  gates: { method: Method; wait: Promise<void> }[] = [];
  private seq = 0;
  private clock = Date.parse('2026-12-27T10:00:00Z');

  now(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }
  nextId(): string {
    this.seq += 1;
    return `00000000-0000-4000-8000-${this.seq.toString(16).padStart(12, '0')}`;
  }
  /** The next call of `method` waits until the returned function is called. */
  hold(method: Method): () => void {
    let release!: () => void;
    const wait = new Promise<void>((r) => (release = r));
    this.gates.push({ method, wait });
    return release;
  }
  data(personId: string): MemoryAccountData {
    return new MemoryAccountData(this, personId);
  }
}

export class MemoryAccountData implements AccountData {
  constructor(
    private readonly world: World,
    private readonly personId: string,
  ) {}

  private async enter(method: Method): Promise<void> {
    this.world.calls.push(`${this.personId} ${method}`);
    const i = this.world.gates.findIndex((g) => g.method === method);
    if (i >= 0) {
      const [g] = this.world.gates.splice(i, 1);
      await g.wait;
    }
    if (this.world.failing.has(method)) throw new Error(`${method} failed`);
  }

  private mine(): AccountRow[] {
    return this.world.rows.get(this.personId) ?? [];
  }

  async list(): Promise<AccountRow[]> {
    await this.enter('list');
    return [...this.mine()].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : a.id < b.id ? -1 : 1)).map((r) => ({ ...r, cards: [...r.cards] }));
  }

  async add(cards: number[], createdAt?: string): Promise<AccountRow> {
    try {
      await this.enter('add');
    } catch {
      throw new SaveError('failed');
    }
    const mine = this.mine();
    if (mine.some((r) => r.cards.join() === cards.join())) throw new SaveError('duplicate');
    if (mine.length >= 50) throw new SaveError('limit');
    const row = { id: this.world.nextId(), cards: [...cards], created_at: createdAt ?? this.world.now() };
    this.world.rows.set(this.personId, [...mine, row]);
    return { ...row, cards: [...row.cards] };
  }

  async remove(id: string): Promise<void> {
    await this.enter('remove');
    this.world.rows.set(
      this.personId,
      this.mine().filter((r) => r.id !== id),
    );
  }

  async touchVisit(): Promise<void> {
    await this.enter('touchVisit');
    const now = this.world.now();
    const v = this.world.visits.get(this.personId);
    if (!v) this.world.visits.set(this.personId, { first_seen: now, last_seen: now });
  }

  async exportData(): Promise<PersonData> {
    await this.enter('exportData');
    const rows = await this.list();
    const v = this.world.visits.get(this.personId);
    return { arrangements: rows.map((r) => ({ cards: r.cards, created_at: r.created_at })), visit: v ? { ...v } : null };
  }

  async deleteAll(): Promise<void> {
    await this.enter('deleteAll');
    this.world.rows.delete(this.personId);
    this.world.visits.delete(this.personId);
  }

  async isAdmin(): Promise<boolean> {
    await this.enter('isAdmin');
    return this.world.admins.has(this.personId);
  }

  async adminUsers(): Promise<AdminUser[]> {
    await this.enter('adminUsers');
    if (!this.world.admins.has(this.personId)) throw Object.assign(new Error('not_admin'), { code: 'P0001' });
    const people = new Set([...this.world.visits.keys(), ...this.world.rows.keys()].filter((id) => (this.world.rows.get(id)?.length ?? 0) > 0 || this.world.visits.has(id)));
    const list = [...people].map((id) => {
      const v = this.world.visits.get(id);
      const rows = [...(this.world.rows.get(id) ?? [])].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      return {
        email: this.world.emails.get(id) ?? `${id.slice(-4)}@example.com`,
        display_name: this.world.names.get(id) ?? null,
        first_seen: v?.first_seen ?? null,
        last_seen: v?.last_seen ?? null,
        cards: rows.map((r) => [...r.cards]),
      };
    });
    list.sort((a, b) => {
      if (a.first_seen && b.first_seen) return a.first_seen < b.first_seen ? 1 : a.first_seen > b.first_seen ? -1 : a.email < b.email ? -1 : 1;
      if (a.first_seen) return -1;
      if (b.first_seen) return 1;
      return a.email < b.email ? -1 : 1;
    });
    return list.slice(0, 2000);
  }
}

/** The account hooks with a person the test sets; `data` is the world's data for that person. */
export function fakeAccount(world: World) {
  let listener: ((p: Person | null) => void) | null = null;
  let person: Person | null = null;
  const signins: HTMLElement[] = [];
  const hooks: AccountHooks = {
    onPerson(cb) {
      listener = cb;
    },
    dataFor: (id) => world.data(id),
    mountSignIn: (el) => {
      signins.push(el);
      el.append(Object.assign(document.createElement('span'), { className: 'fake-signin', textContent: 'sign-in controls' }));
    },
  };
  return {
    hooks,
    signins,
    /** Sends the page a person (or null), as the sign-in library does: the same person again is a repeated SIGNED_IN. */
    set(next: Person | null) {
      person = next;
      listener?.(next);
    },
    current: () => person,
  };
}

export const ANN: Person = { id: '00000000-0000-4000-8000-0000000000aa', email: 'ann@example.com' };
export const BOB: Person = { id: '00000000-0000-4000-8000-0000000000bb', email: 'bob@example.com' };
export const ADMIN: Person = { id: '00000000-0000-4000-8000-0000000000ad', email: 'admin@example.com' };

/**
 * n different arrangements, none of them sorted, reversed, the organ pipe, the adversary's or a shuffle the tests
 * make: sorted cards with one pair of places swapped, a different pair each (190 pairs).
 */
export function distinctArrangements(n: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < 20 && out.length < n; i++)
    for (let j = i + 1; j < 20 && out.length < n; j++) {
      const c = Array.from({ length: 20 }, (_, k) => k + 1);
      [c[i], c[j]] = [c[j], c[i]];
      out.push(c);
    }
  return out;
}
