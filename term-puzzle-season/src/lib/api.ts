/**
 * The page's calls to the database: the functions of migration 0001 through `rpc`, and the reads and the pool inserts
 * through the Data API under the signed-in person's token, so row level security and the grants decide (SPEC
 * section 5). Selects name their columns: `groups.join_code`, `seasons.share_code` and `season_puzzles.statement` are
 * granted to no role, so a bare `select()` (`*`) is refused (SPEC, notes for Builder). Pool rows are inserted without
 * reading them back: `pool` has no select policy.
 */
import type { PoolRow } from '../core/pool';
import type { UploadPoolRow } from '../core/upload';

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
  show_times: boolean;
  created_at: string;
}
export interface SolveRow {
  season_puzzle_id: string;
  stage: number;
  solved_at: string;
}
export type GroupPatch = Partial<Pick<GroupRow, 'name' | 'tz' | 'max_players' | 'retention_days'>>;
export type SeasonPatch = Partial<Pick<SeasonRow, 'name' | 'cadence' | 'ai_policy' | 'ai_note' | 'show_times'>>;
export interface NewSeason {
  group_id: string;
  name: string;
  cadence: string;
  ai_policy: string | null;
  ai_note: string | null;
}
export interface NewPuzzle {
  season_id: string;
  position: number;
  kind: 'library';
  puzzle_key: string;
  title: string;
  stages: number;
  open_at: string;
  close_at: string;
}
/** An organiser's own puzzle (AC-46): a statement and its stages, no key; its pool rows hold the input text. */
export interface NewUploadPuzzle {
  season_id: string;
  position: number;
  kind: 'upload';
  title: string;
  statement: string;
  stages: number;
  open_at: string;
  close_at: string;
}
export type PuzzlePatch = Partial<Pick<SeasonPuzzleRow, 'position' | 'kind' | 'puzzle_key' | 'title' | 'stages' | 'open_at' | 'close_at'>>;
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
/** join_group's answer: the group, the nickname, and each season's AI-use policy for the join confirmation (AC-26). */
export interface Joined {
  group_id: string;
  group_name: string;
  nickname: string;
  member_id: string;
  seasons: { season_id: string; name: string; ai_policy: string | null; ai_note: string | null }[];
}
export type Assigned = { kind: 'seed'; puzzle_key: string; seed: number } | { kind: 'text'; input: string };

/** One row of the board (AC-31): `last_solved` only to the organiser, or to members when the season shows times. */
export interface BoardEntry {
  rank: number;
  nickname: string;
  days_solved: number;
  current_streak: number;
  longest_streak: number;
  stages_solved: number;
  mine?: boolean;
  last_solved?: string | null;
}
/** season_board's answer (migration 0002). */
export interface Board {
  group_name: string;
  season_name: string;
  cadence: string;
  days_label: string;
  show_times: boolean;
  tz: string;
  organiser: boolean;
  rows: BoardEntry[];
}
/** shared_board's answer: what a visitor with the link may see (AC-32). */
export interface SharedBoard {
  group_name: string;
  season_name: string;
  days_label: string;
  policy_sentence: string;
  rows: BoardEntry[];
}
export interface AdminUser {
  email: string | null;
  display_name: string | null;
  first_seen: string | null;
  last_seen: string | null;
  groups_run: number;
  groups_joined: number;
}
export interface AdminGroup {
  name: string;
  organiser_email: string | null;
  created_at: string;
  players: number;
  puzzles: number;
  active_days: number;
  purged_at: string | null;
}
export type Phase = 'not_open' | 'open' | 'closed';

export interface Api {
  touchVisit(): Promise<void>;
  myGroups(): Promise<{ groups: GroupRow[]; members: MemberRow[] }>;
  group(id: string): Promise<GroupRow | null>;
  seasons(groupId: string): Promise<SeasonRow[]>;
  puzzles(seasonIds: string[]): Promise<SeasonPuzzleRow[]>;
  createGroup(name: string, tz: string, confirmed: boolean): Promise<Answer<{ group_id: string; season_id: string; season_puzzle_id: string; join_code: string }>>;
  joinGroup(code: string, nickname: string, ageOk: boolean): Promise<Answer<Joined>>;
  joinCodeOf(groupId: string): Promise<Answer<{ join_code: string }>>;
  groupProgress(groupId: string): Promise<Answer<{ players: Player[] }>>;
  poolStatus(seasonPuzzleId: string): Promise<Answer<{ total: number; claimed: number; next_idx?: number }>>;
  insertPool(rows: PoolRow[] | UploadPoolRow[]): Promise<void>;
  assignInput(seasonPuzzleId: string): Promise<Answer<Assigned>>;
  recordAnswer(seasonPuzzleId: string, stage: number, answer: string): Promise<Answer<{ correct: boolean; stage?: number }>>;
  mySolves(seasonPuzzleId: string): Promise<number[]>;
  /** The signed-in person's own solves of these season puzzles, with their times (AC-23, AC-25). */
  solvesOf(seasonPuzzleIds: string[]): Promise<SolveRow[]>;
  /** One season puzzle, read again before inputs are made for it (review R1.2-2). */
  puzzle(id: string): Promise<SeasonPuzzleRow | null>;
  updateGroup(id: string, patch: GroupPatch): Promise<void>;
  insertSeason(row: NewSeason): Promise<string>;
  updateSeason(id: string, patch: SeasonPatch): Promise<void>;
  insertPuzzles(rows: NewPuzzle[]): Promise<void>;
  updatePuzzle(id: string, patch: PuzzlePatch): Promise<void>;
  deletePuzzle(id: string): Promise<void>;
  resetPool(seasonPuzzleId: string): Promise<Answer<{ deleted: number }>>;
  // Milestone 3 (migration 0002).
  seasonBoard(seasonId: string): Promise<Answer<Board>>;
  setShare(seasonId: string, on: boolean, rotate?: boolean): Promise<Answer<{ share_code: string | null }>>;
  shareCodeOf(seasonId: string): Promise<Answer<{ share_code: string | null }>>;
  sharedBoard(code: string): Promise<Answer<SharedBoard>>;
  removeMember(memberId: string): Promise<Answer<object>>;
  leaveGroup(groupId: string): Promise<Answer<object>>;
  newJoinCode(groupId: string): Promise<Answer<{ join_code: string }>>;
  exportMyData(): Promise<Answer<Record<string, unknown>>>;
  deleteMyData(): Promise<Answer<{ groups: number; memberships: number }>>;
  purgeExpired(): Promise<Answer<{ groups: number }>>;
  isAdmin(): Promise<boolean>;
  adminUsers(): Promise<Answer<{ users: AdminUser[] }>>;
  adminGroups(): Promise<Answer<{ groups: AdminGroup[] }>>;
  puzzlePhase(seasonPuzzleId: string): Promise<Answer<{ phase: Phase }>>;
  // Milestone 5 (AC-46, AC-49): an organiser's own puzzle, and the statement of one (0001's puzzle_statement).
  insertUploadPuzzle(row: NewUploadPuzzle): Promise<string>;
  puzzleStatement(seasonPuzzleId: string): Promise<Answer<{ statement: string | null }>>;
}

export const GROUP_COLS = 'id,user_id,name,tz,max_players,retention_days,purged_at,created_at';
export const SEASON_COLS = 'id,group_id,name,cadence,ai_policy,ai_note,show_times,created_at';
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

/** The refusal code a Data API error stands for (SPEC section 5, "Codes": constraint refusals the page maps; D-8, D-24). */
export function codeOfError(e: PgError | null | undefined): string {
  const message = e?.message ?? '';
  for (const code of ['too_many_seasons', 'too_many_puzzles', 'too_many_inputs', 'puzzle_in_use', 'bad_times', 'too_many_uploads', 'too_much_upload', 'pool_kind_mismatch']) if (message.startsWith(code)) return code;
  if (e?.code === '23505' && /puzzle_key_key/.test(message)) return 'puzzle_taken';
  // The same input text twice in one puzzle (AC-48): 0001's unique key on the input's hash.
  if (e?.code === '23505' && /pool_input_hash_key/.test(message)) return 'input_taken';
  // Another puzzle at the same place of the season (review R5.1-6 (a)): 0001's unique (season_id, position).
  if (e?.code === '23505' && /season_puzzles_position_key/.test(message)) return 'position_taken';
  if (e?.code === '23514') {
    const checks: [RegExp, string][] = [
      [/times_check/, 'bad_times'],
      [/seasons_name_check/, 'bad_season_name'],
      [/groups_name_check/, 'bad_name'],
      [/season_puzzles_title_check/, 'bad_title'],
      [/season_puzzles_statement_check/, 'bad_statement'],
      [/ai_note_check/, 'bad_note'],
      [/retention_days_check/, 'bad_retention'],
      [/max_players_check/, 'bad_max_players'],
      [/groups_tz_check/, 'bad_zone'],
    ];
    for (const [re, code] of checks) if (re.test(message)) return code;
  }
  if (e?.code === '42501') return 'not_allowed';
  return 'network';
}

type Result = { data: unknown; error: PgError | null };

/** A query of supabase-js: filters and a read-back chain, and it is awaited for its result. */
export interface Query extends PromiseLike<Result> {
  eq(col: string, v: string): Query;
  in(col: string, v: string[]): Query;
  order(col: string, o?: { ascending: boolean }): Query;
  select(cols: string): Query;
}

/** What the page needs of a supabase-js client bound to the app's schema. */
export interface DataClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<Result>;
  from(table: string): {
    select(cols: string): Query;
    insert(rows: unknown[]): Query;
    update(patch: Record<string, unknown>): Query;
    delete(): Query;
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

  /** A write that must touch one row: row level security answers a write it does not allow with no row, not an error. */
  private async one(p: PromiseLike<Result>): Promise<void> {
    const rows = await this.rows<{ id: string }>(p);
    if (rows.length === 0) throw new ApiError('not_allowed', 'no row written');
  }

  private async rows<T>(p: PromiseLike<Result>): Promise<T[]> {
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
    return this.call<Joined>('join_group', { code, nickname, age_ok: ageOk });
  }

  joinCodeOf(groupId: string) {
    return this.call<{ join_code: string }>('join_code_of', { group_id: groupId });
  }

  groupProgress(groupId: string) {
    return this.call<{ players: Player[] }>('group_progress', { group_id: groupId });
  }

  poolStatus(seasonPuzzleId: string) {
    return this.call<{ total: number; claimed: number; next_idx?: number }>('pool_status', { season_puzzle_id: seasonPuzzleId });
  }

  async insertPool(rows: PoolRow[] | UploadPoolRow[]): Promise<void> {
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

  async solvesOf(seasonPuzzleIds: string[]): Promise<SolveRow[]> {
    if (seasonPuzzleIds.length === 0) return [];
    return this.rows<SolveRow>(this.client.from('solves').select('season_puzzle_id,stage,solved_at').in('season_puzzle_id', seasonPuzzleIds));
  }

  async puzzle(id: string): Promise<SeasonPuzzleRow | null> {
    return (await this.rows<SeasonPuzzleRow>(this.client.from('season_puzzles').select(PUZZLE_COLS).eq('id', id)))[0] ?? null;
  }

  updateGroup(id: string, patch: GroupPatch): Promise<void> {
    return this.one(this.client.from('groups').update(patch).eq('id', id).select('id'));
  }

  async insertSeason(row: NewSeason): Promise<string> {
    const [made] = await this.rows<{ id: string }>(this.client.from('seasons').insert([row]).select('id'));
    if (!made) throw new ApiError('not_allowed', 'no season made');
    return made.id;
  }

  updateSeason(id: string, patch: SeasonPatch): Promise<void> {
    return this.one(this.client.from('seasons').update(patch).eq('id', id).select('id'));
  }

  async insertPuzzles(rows: NewPuzzle[]): Promise<void> {
    if (rows.length === 0) return;
    const made = await this.rows<{ id: string }>(this.client.from('season_puzzles').insert(rows).select('id'));
    if (made.length !== rows.length) throw new ApiError('not_allowed', 'not every puzzle was added');
  }

  updatePuzzle(id: string, patch: PuzzlePatch): Promise<void> {
    return this.one(this.client.from('season_puzzles').update(patch).eq('id', id).select('id'));
  }

  deletePuzzle(id: string): Promise<void> {
    return this.one(this.client.from('season_puzzles').delete().eq('id', id).select('id'));
  }

  resetPool(seasonPuzzleId: string) {
    return this.call<{ deleted: number }>('reset_pool', { season_puzzle_id: seasonPuzzleId });
  }

  seasonBoard(seasonId: string) {
    return this.call<Board>('season_board', { season_id: seasonId });
  }

  setShare(seasonId: string, on: boolean, rotate = false) {
    return this.call<{ share_code: string | null }>('set_share', { season_id: seasonId, on, rotate });
  }

  shareCodeOf(seasonId: string) {
    return this.call<{ share_code: string | null }>('share_code_of', { season_id: seasonId });
  }

  sharedBoard(code: string) {
    return this.call<SharedBoard>('shared_board', { code });
  }

  removeMember(memberId: string) {
    return this.call<object>('remove_member', { member_id: memberId });
  }

  leaveGroup(groupId: string) {
    return this.call<object>('leave_group', { group_id: groupId });
  }

  newJoinCode(groupId: string) {
    return this.call<{ join_code: string }>('new_join_code', { group_id: groupId });
  }

  exportMyData() {
    return this.call<Record<string, unknown>>('export_my_data');
  }

  deleteMyData() {
    return this.call<{ groups: number; memberships: number }>('delete_my_data');
  }

  purgeExpired() {
    return this.call<{ groups: number }>('purge_expired');
  }

  async isAdmin(): Promise<boolean> {
    const { data, error } = await this.client.rpc('is_admin');
    if (error) throw new ApiError(codeOfError(error), error.message ?? 'error');
    return data === true;
  }

  adminUsers() {
    return this.call<{ users: AdminUser[] }>('admin_users');
  }

  adminGroups() {
    return this.call<{ groups: AdminGroup[] }>('admin_groups');
  }

  puzzlePhase(seasonPuzzleId: string) {
    return this.call<{ phase: Phase }>('puzzle_phase', { season_puzzle_id: seasonPuzzleId });
  }

  async insertUploadPuzzle(row: NewUploadPuzzle): Promise<string> {
    // Read back by `id` only: `statement` is granted to no role for select.
    const [made] = await this.rows<{ id: string }>(this.client.from('season_puzzles').insert([row]).select('id'));
    if (!made) throw new ApiError('not_allowed', 'no puzzle made');
    return made.id;
  }

  puzzleStatement(seasonPuzzleId: string) {
    return this.call<{ statement: string | null }>('puzzle_statement', { season_puzzle_id: seasonPuzzleId });
  }
}
