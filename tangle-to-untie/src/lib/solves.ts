/**
 * A signed-in player's data in `app_tangle_to_untie` (SPEC section 5.6), through the page's one Supabase client:
 * `record_visit()`, the solves (save, list, delete all), the visit row for the export, and the admin list.
 *
 * Every call is made for one person, named by their user id, and carries that person's own token: the session is read
 * first, and when it is no longer that person's (another account signed in, in this tab or another) the call is not
 * sent and `PersonChanged` is thrown (D-51); when the session could not be renewed, nothing is sent either and the
 * call fails with a `DataError` (D-62). So a save the page decided for A can never land in B's account, whatever
 * the client's session has become meanwhile. Reads and deletes also filter by the person's id, beside row level
 * security.
 *
 * What is sent: the five columns of a solve (puzzle, replay, moves, peak, hints), never the kept game's localStorage
 * value, its key or the drawing's quarter turn (Manager's condition, acceptance/m3.md).
 */
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import type { AppClient } from './supabase';

/** Lines longer than this are not saved (AC-40; the table's check is 1 to 600 moves). */
export const MAX_SAVED_MOVES = 600;
/** The newest solves a person keeps (the trigger) and the most a read returns (section 5.6). */
export const KEPT = 100;

export type SolvePuzzle = 'goeritz' | 'warmup';

/** A finished line as saved: exactly the five columns the insert grant names. */
export interface SolveInput {
  puzzle: SolvePuzzle;
  replay: string;
  moves: number;
  peak: number;
  hints: number;
}

export interface Solve extends SolveInput {
  id: string;
  created_at: string;
}

export interface Visit {
  first_seen: string;
  last_seen: string;
}

export interface AdminPerson {
  email: string;
  name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  solves: number;
  fewest: number | null;
}

/** The person the page acts for is no longer the client's session: nothing was sent. */
export class PersonChanged extends Error {
  constructor() {
    super('The signed-in account changed.');
    this.name = 'PersonChanged';
  }
}

/** admin_people() refused: the person is not a HintWise admin (SQLSTATE 42501). */
export class NotAdmin extends Error {
  constructor() {
    super('This page is for HintWise admins.');
    this.name = 'NotAdmin';
  }
}

/** A failed call: the Data API's message, or the network's. */
export class DataError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = 'DataError';
  }
}

/** The parts of the app's client used here. */
export type DataClient = Pick<AppClient, 'from' | 'rpc' | 'auth'>;

export interface SolvesApi {
  /** record_visit() (AC-38). */
  recordVisit(person: string): Promise<void>;
  /** Saves a finished line: 'saved', or 'already' when the same line is saved already (23505, which counts as saved). */
  save(person: string, solve: SolveInput): Promise<'saved' | 'already'>;
  /** The person's solves, newest first (at most 100). */
  list(person: string): Promise<Solve[]>;
  /** The person's visit row, or null. */
  visit(person: string): Promise<Visit | null>;
  /** Deletes every solve of the person; the number deleted. */
  deleteAll(person: string): Promise<number>;
  /** admin_people(): everyone who signed in, or NotAdmin. */
  adminPeople(person: string): Promise<AdminPerson[]>;
}

type Headed<T> = { setHeader(name: string, value: string): T };

const failed = (error: { message?: string; code?: string }): DataError => new DataError(error.message || 'The request failed.', error.code ?? '');

export function solvesApi(client: DataClient): SolvesApi {
  /**
   * The person's own token. PersonChanged when the client's session is someone else's, or nobody's with no error (a
   * sign-out or sign-in the page hears of next, by the library's event). A DataError when the library could not
   * renew the session (`getSession()` answers no session with an error: the token is past its hour and the refresh
   * failed, as offline): the library keeps the session and sends no event, so the page still shows the person, and the
   * call has failed like any other (R4.1-2, D-62). Either way nothing is sent.
   */
  async function tokenOf(person: string): Promise<string> {
    const { data, error } = await client.auth.getSession();
    const session = data.session;
    if (!session && error) throw new DataError(error.message || 'Could not renew the sign-in.', error.code ?? '');
    if (!session || session.user.id !== person) throw new PersonChanged();
    return session.access_token;
  }
  const as = async <T extends Headed<T>>(person: string, query: () => T): Promise<T> => {
    const token = await tokenOf(person);
    return query().setHeader('Authorization', `Bearer ${token}`);
  };

  return {
    async recordVisit(person) {
      const { error } = await as(person, () => client.rpc('record_visit'));
      if (error) throw failed(error);
    },

    async save(person, solve) {
      const row: SolveInput = { puzzle: solve.puzzle, replay: solve.replay, moves: solve.moves, peak: solve.peak, hints: solve.hints };
      const { error } = await as(person, () => client.from('solves').insert(row));
      if (!error) return 'saved';
      if (error.code === '23505') return 'already';
      throw failed(error);
    },

    async list(person) {
      const { data, error } = await as(person, () =>
        client
          .from('solves')
          .select('id,puzzle,replay,moves,peak,hints,created_at')
          .eq('user_id', person)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(KEPT),
      );
      if (error) throw failed(error);
      return (data ?? []) as Solve[];
    },

    async visit(person) {
      const { data, error } = await as(person, () => client.from('visits').select('first_seen,last_seen').eq('user_id', person).limit(1));
      if (error) throw failed(error);
      const rows = (data ?? []) as Visit[];
      return rows[0] ?? null;
    },

    async deleteAll(person) {
      const { data, error } = await as(person, () => client.from('solves').delete().eq('user_id', person).select('id'));
      if (error) throw failed(error);
      return (data ?? []).length;
    },

    async adminPeople(person) {
      const { data, error } = await as(person, () => client.rpc('admin_people'));
      if (error) {
        if (error.code === '42501') throw new NotAdmin();
        throw failed(error);
      }
      const people = (data as { people?: unknown } | null)?.people;
      return Array.isArray(people) ? (people as AdminPerson[]) : [];
    },
  };
}

/**
 * True when the client keeps a session it could not renew: the token is past its hour and the service could not be
 * reached (getSession() answers no session with a retryable fetch error; the library keeps the session in storage). A
 * page loaded in that state hears "nobody" from the library, though nobody signed out (M4-D1, D-62).
 */
export async function renewalFailed(client: Pick<DataClient, 'auth'>): Promise<boolean> {
  try {
    const { data, error } = await client.auth.getSession();
    return !data.session && isAuthRetryableFetchError(error);
  } catch {
    return false;
  }
}

/** The JSON file "Export my data" downloads (AC-41): the solves and the first and last visit; nothing else. */
export function exportJson(solves: readonly Solve[], visit: Visit | null, now: Date = new Date()): string {
  return `${JSON.stringify(
    {
      app: 'Tangle to Untie',
      exported_at: now.toISOString(),
      first_seen: visit?.first_seen ?? null,
      last_seen: visit?.last_seen ?? null,
      solves: solves.map((s) => ({ created_at: s.created_at, puzzle: s.puzzle, moves: s.moves, peak: s.peak, hints: s.hints, replay: s.replay })),
    },
    null,
    2,
  )}\n`;
}
