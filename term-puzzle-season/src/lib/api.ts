/**
 * The page's calls to the database: the functions of migration 0001 through `rpc`, and the reads and the pool inserts
 * through the Data API under the signed-in person's token, so row level security and the grants decide (SPEC
 * section 5). Selects name their columns: `groups.join_code`, `seasons.share_code` and `season_puzzles.statement` are
 * granted to no role, so a bare `select()` (`*`) is refused (SPEC, notes for Builder). Pool rows are inserted without
 * reading them back: `pool` has no select policy.
 */
import type { PoolRow } from '../core/pool';

/** A refusal: `{ ok: false, code }` from a function, or a Data API error mapped to a code (D-8). */
export interface Refusal {
  ok: false;
  code: string;
  retry_at?: string;
  open_at?: string;
}
export type Answer<T> = ({ ok: true } & T) | Refusal;

export interface GroupRow {
  id: string;
  user_id: string;
  name: string;
  tz: string;
  max_players: number;
  retention_days: number;
  purged_at: string | null;
  created_at: string;
}
export interface MemberRow {
  id: string;
  group_id: string;
  nickname: string;
}
export interface SeasonRow {
  id: string;
  group_id: string;
  name: string;
  cadence: string;
  ai_policy: string | null;
  ai_note: string | null;
}
export interface SeasonPuzzleRow {
  id: string;
  season_id: string;
  position: number;
  kind: 'library' | 'upload';
  puzzle_key: string | null;
  title: string;
  stages: number;
  open_at: string;
  close_at: string;
}
export interface Player {
  member_id: string;
  nickname: string;
  stages_solved: number;
}
export type Assigned = { kind: 'seed'; puzzle_key: string; seed: number } | { kind: 'text'; input: string };

export interface Api {
  touchVisit(): Promise<void>;
  myGroups(): Promise<{ groups: GroupRow[]; members: MemberRow[] }>;
  group(id: string): Promise<GroupRow | null>;
  seasons(groupId: string): Promise<SeasonRow[]>;
  puzzles(seasonIds: string[]): Promise<SeasonPuzzleRow[]>;
  createGroup(name: string, tz: string, confirmed: boolean): Promise<Answer<{ group_id: string; season_id: string; season_puzzle_id: string; join_code: string }>>;
  joinGroup(code: string, nickname: string, ageOk: boolean): Promise<Answer<{ group_id: string; group_name: string; nickname: string; member_id: string }>>;
  joinCodeOf(groupId: string): Promise<Answer<{ join_code: string }>>;
  groupProgress(groupId: string): Promise<Answer<{ players: Player[] }>>;
  poolStatus(seasonPuzzleId: string): Promise<Answer<{ total: number; claimed: number }>>;
  insertPool(rows: PoolRow[]): Promise<void>;
  assignInput(seasonPuzzleId: string): Promise<Answer<Assigned>>;
  recordAnswer(seasonPuzzleId: string, stage: number, answer: string): Promise<Answer<{ correct: boolean; stage?: number }>>;
  mySolves(seasonPuzzleId: string): Promise<number[]>;
}

export const GROUP_COLS = 'id,user_id,name,tz,max_players,retention_days,purged_at,created_at';
export const SEASON_COLS = 'id,group_id,name,cadence,ai_policy,ai_note';
export const PUZZLE_COLS = 'id,season_id,position,kind,puzzle_key,title,stages,open_at,close_at';

/** A transport failure or an unexpected Data API error: the page shows the general sentence and a way to try again. */
export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

interface PgError {
  code?: string;
  message?: string;
  details?: string | null;
}

/** The refusal code a Data API error stands for (SPEC section 5, "Codes": constraint refusals the page maps). */
export function codeOfError(e: PgError | null | undefined): string {
  const message = e?.message ?? '';
  for (const code of ['too_many_seasons', 'too_many_puzzles', 'too_many_inputs', 'puzzle_in_use']) if (message.startsWith(code)) return code;
  if (e?.code === '23505' && /puzzle_key_key/.test(message)) return 'puzzle_taken';
  if (e?.code === '23514' && /times_check/.test(message)) return 'bad_times';
  if (e?.code === '42501') return 'not_allowed';
  return 'network';
}

/** What the page needs of a supabase-js client bound to the app's schema. */
export interface DataClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: PgError | null }>;
  from(table: string): {
    select(cols: string): {
      eq(col: string, v: string): PromiseLike<{ data: unknown; error: PgError | null }> & { order(col: string, o?: { ascending: boolean }): PromiseLike<{ data: unknown; error: PgError | null }> };
      in(col: string, v: string[]): PromiseLike<{ data: unknown; error: PgError | null }>;
      order(col: string, o?: { ascending: boolean }): PromiseLike<{ data: unknown; error: PgError | null }>;
    };
    insert(rows: unknown[]): PromiseLike<{ error: PgError | null }>;
  };
}

export class SupabaseApi implements Api {
  private readonly client: DataClient;
  constructor(client: unknown) {
    this.client = client as DataClient;
  }

  private async call<T>(fn: string, args: Record<string, unknown> = {}): Promise<Answer<T>> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw new ApiError(codeOfError(error), error.message ?? 'error');
    const answer = data as Answer<T> | null;
    if (!answer || typeof answer !== 'object' || typeof (answer as { ok?: unknown }).ok !== 'boolean') throw new ApiError('network', `unexpected answer from ${fn}`);
    return answer;
  }

  private async rows<T>(p: PromiseLike<{ data: unknown; error: PgError | null }>): Promise<T[]> {
    const { data, error } = await p;
    if (error) throw new ApiError(codeOfError(error), error.message ?? 'error');
    return (data ?? []) as T[];
  }

  async touchVisit(): Promise<void> {
    await this.call('touch_visit');
  }

  async myGroups(): Promise<{ groups: GroupRow[]; members: MemberRow[] }> {
    const [groups, members] = await Promise.all([
      this.rows<GroupRow>(this.client.from('groups').select(GROUP_COLS).order('created_at', { ascending: false })),
      this.rows<MemberRow>(this.client.from('members').select('id,group_id,nickname').order('joined_at', { ascending: false })),
    ]);
    return { groups, members };
  }

  async group(id: string): Promise<GroupRow | null> {
    return (await this.rows<GroupRow>(this.client.from('groups').select(GROUP_COLS).eq('id', id)))[0] ?? null;
  }

  seasons(groupId: string): Promise<SeasonRow[]> {
    return this.rows<SeasonRow>(this.client.from('seasons').select(SEASON_COLS).eq('group_id', groupId).order('created_at', { ascending: false }));
  }

  async puzzles(seasonIds: string[]): Promise<SeasonPuzzleRow[]> {
    if (seasonIds.length === 0) return [];
    const rows = await this.rows<SeasonPuzzleRow>(this.client.from('season_puzzles').select(PUZZLE_COLS).in('season_id', seasonIds));
    return rows.sort((a, b) => a.position - b.position);
  }

  createGroup(name: string, tz: string, confirmed: boolean) {
    return this.call<{ group_id: string; season_id: string; season_puzzle_id: string; join_code: string }>('create_group', { name, tz, organiser_confirmed: confirmed });
  }

  joinGroup(code: string, nickname: string, ageOk: boolean) {
    return this.call<{ group_id: string; group_name: string; nickname: string; member_id: string }>('join_group', { code, nickname, age_ok: ageOk });
  }

  joinCodeOf(groupId: string) {
    return this.call<{ join_code: string }>('join_code_of', { group_id: groupId });
  }

  groupProgress(groupId: string) {
    return this.call<{ players: Player[] }>('group_progress', { group_id: groupId });
  }

  poolStatus(seasonPuzzleId: string) {
    return this.call<{ total: number; claimed: number }>('pool_status', { season_puzzle_id: seasonPuzzleId });
  }

  async insertPool(rows: PoolRow[]): Promise<void> {
    const { error } = await this.client.from('pool').insert(rows);
    if (error) throw new ApiError(codeOfError(error), error.message ?? 'error');
  }

  assignInput(seasonPuzzleId: string) {
    return this.call<Assigned>('assign_input', { season_puzzle_id: seasonPuzzleId });
  }

  recordAnswer(seasonPuzzleId: string, stage: number, answer: string) {
    return this.call<{ correct: boolean; stage?: number }>('record_answer', { season_puzzle_id: seasonPuzzleId, stage, answer });
  }

  async mySolves(seasonPuzzleId: string): Promise<number[]> {
    const rows = await this.rows<{ stage: number }>(this.client.from('solves').select('stage').eq('season_puzzle_id', seasonPuzzleId));
    return rows.map((r) => r.stage).sort();
  }
}
