/**
 * An instructor's calls (AC-68, AC-71): their `classes` rows (own rows for select and delete, SPEC section 5), and the
 * functions `create_class`, `class_results` and `remove_member`. `#/teach` lists and deletes classes without calling
 * `class_results` (risk 5), so a flooded class never stops the list.
 *
 * Every call carries onAuth's token, whatever its age, and is not sent without one (D-99's rule for calls that delete
 * or export a person's data): deleting a class or a member deletes the members' data, and `class_results` and its CSV
 * export it, so none of them may ever leave with another tab's newer session (knowledge/README.md, 28 December 2026;
 * R3.F1-1). An expired token is refused by the server and the page says the call failed; a second press, after
 * supabase-js has refreshed the session, works. A failure throws an `AccountError`.
 */
import { AccountError, type Query } from './account-api';

export interface ClassRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly created_at: string;
}

export interface MemberLevelRow {
  readonly level_key: string;
  readonly answer: unknown;
  readonly moves: number | null;
  readonly created_at: string;
}

export interface MemberRunRow {
  readonly level_key: string;
  readonly answer: unknown;
  readonly steps: number | null;
  readonly created_at: string;
}

export interface MemberResults {
  readonly member_id: string;
  readonly adjective: number;
  readonly noun: number;
  readonly joined_at: string;
  readonly levels: readonly MemberLevelRow[];
  readonly runs: readonly MemberRunRow[];
}

export interface ClassResults {
  readonly name: string;
  readonly members: readonly MemberResults[];
}

export interface TeachApi {
  list(): Promise<readonly ClassRow[]>;
  create(name: string): Promise<{ id: string; code: string } | 'bad_name' | 'limit'>;
  /** Deletes a class (its members and their answers by cascade). */
  remove(id: string): Promise<void>;
  /** `not_found` also for a class of someone else (`not_owner`): the page says only that it is not here. */
  results(id: string): Promise<ClassResults | 'not_found'>;
  removeMember(memberId: string): Promise<void>;
}

/** The part of supabase-js these calls use. */
export interface TeachClient {
  rpc(fn: string, args: Record<string, unknown>): Query;
  from(table: string): {
    select(columns: string): { order(column: string, opts: { ascending: boolean }): Query };
    delete(): { eq(column: string, value: string): Query };
  };
}

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const word = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 63;
const numOrNull = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);

async function send(p: Query, what: string): Promise<unknown> {
  let r: Awaited<Query>;
  try {
    r = await p;
  } catch {
    throw new AccountError(`${what}: could not reach the database`);
  }
  if (r.error) throw new AccountError(`${what}: ${r.error.message}`);
  return r.data;
}

/** The members of `class_results`' answer, each checked; a member that is not the contract is left out. */
export function membersOf(x: unknown): MemberResults[] {
  if (!Array.isArray(x)) return [];
  const out: MemberResults[] = [];
  for (const m of x) {
    const r = obj(m);
    if (typeof r.member_id !== 'string' || !word(r.adjective) || !word(r.noun)) continue;
    const levels = (Array.isArray(r.levels) ? r.levels : []).map(obj).filter((l) => typeof l.level_key === 'string');
    const runs = (Array.isArray(r.runs) ? r.runs : []).map(obj).filter((l) => typeof l.level_key === 'string');
    out.push({
      member_id: r.member_id,
      adjective: r.adjective as number,
      noun: r.noun as number,
      joined_at: String(r.joined_at ?? ''),
      levels: levels.map((l) => ({ level_key: l.level_key as string, answer: l.answer, moves: numOrNull(l.moves), created_at: String(l.created_at ?? '') })),
      runs: runs.map((l) => ({ level_key: l.level_key as string, answer: l.answer, steps: numOrNull(l.steps), created_at: String(l.created_at ?? '') })),
    });
  }
  return out;
}

export function supabaseTeach(client: TeachClient, token: () => string | null): TeachApi {
  // Always onAuth's token, and nothing without one (D-99).
  const own = (q: () => Query, what: string) => {
    const t = token();
    if (!t) return Promise.reject(new AccountError(`${what}: not signed in`));
    return send(q().setHeader('Authorization', `Bearer ${t}`), what);
  };
  return {
    async list() {
      const data = await own(() => client.from('classes').select('id,code,name,created_at').order('created_at', { ascending: true }), 'classes');
      if (!Array.isArray(data)) throw new AccountError('classes: unexpected answer');
      return data
        .map(obj)
        .filter((r) => typeof r.id === 'string' && typeof r.code === 'string' && typeof r.name === 'string')
        .map((r) => ({ id: r.id as string, code: r.code as string, name: r.name as string, created_at: String(r.created_at ?? '') }));
    },
    async create(name) {
      const d = obj(await own(() => client.rpc('create_class', { name }), 'create_class'));
      if (d.ok === true && typeof d.id === 'string' && typeof d.code === 'string') return { id: d.id, code: d.code };
      if (d.ok === false && (d.error === 'bad_name' || d.error === 'limit')) return d.error;
      throw new AccountError('create_class: unexpected answer');
    },
    async remove(id) {
      await own(() => client.from('classes').delete().eq('id', id), 'classes');
    },
    async results(id) {
      const d = obj(await own(() => client.rpc('class_results', { class_id: id }), 'class_results'));
      if (d.ok === true && typeof d.name === 'string') return { name: d.name, members: membersOf(d.members) };
      if (d.ok === false && (d.error === 'not_found' || d.error === 'not_owner')) return 'not_found';
      throw new AccountError('class_results: unexpected answer');
    },
    async removeMember(memberId) {
      const d = obj(await own(() => client.rpc('remove_member', { member_id: memberId }), 'remove_member'));
      // Already gone (another tab removed them, or the class went): the member is not there, which is what was asked.
      if (d.ok === true || (d.ok === false && d.error === 'not_found')) return;
      throw new AccountError('remove_member: unexpected answer');
    },
  };
}
