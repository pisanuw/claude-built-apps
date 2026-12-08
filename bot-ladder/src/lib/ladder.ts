/**
 * The ladders (milestone 5: AC-60 to AC-73), through migration 0001's functions and 0002's and 0003's additions:
 * the public standings, match lists and replays that a visitor reads (anon), entering and withdrawing, class
 * ladders with their join codes and the teacher's view, and the admin panel's reads and moderation. And the hub's
 * three admin routes (AC-53: "Run round now", its progress, and the runner key's hash for "Authorize the runner").
 *
 * As in src/lib/store.ts, every call answers an Outcome and never throws, and a refusal is shown in the
 * database's own words.
 */
import { run, type Outcome, type StoreClient } from './store.ts';

export type Track = 'human' | 'agent';

export interface PublicLadder {
  id: string;
  track: Track;
  name: string;
}

/** One row of a ladder's standings (standings_of in 0001: pending and active entries, in rating order). */
export interface Standing {
  rank: number;
  entryId: string;
  status: string;
  handle: string | null;
  botName: string;
  version: number;
  rating: number;
  wins: number;
  draws: number;
  losses: number;
  rounds: number;
  agentNote: string | null;
  house: boolean;
  botId: string;
  versionId: string;
}

export interface LadderMatch {
  matchId: string;
  roundId: string;
  mapId: string;
  seed: number;
  /**
   * The record's `a` is the pair's first entry, whichever side it played (the hub plays each pair both ways
   * round): true when it played as the replay's player A, false when it played as player B (R5.1-2).
   * `winner` and `forfeit` are in the record's terms, `a` and `b`, not the replay's sides.
   */
  aSideFirst: boolean;
  winner: 'a' | 'b' | 'draw';
  ticks: number;
  forfeit: 'a' | 'b' | 'both' | null;
  aBot: string;
  aHandle: string | null;
  bBot: string;
  bHandle: string | null;
  aBotId: string;
  bBotId: string;
  /** The side is a house bot (0003). A null handle alone does not say so: it is also a person with no display name (R5.1-1). */
  aHouse: boolean;
  bHouse: boolean;
  createdAt: string;
  /** A row in `replays`: a replay or the hub's mark. */
  hasReplay: boolean;
  /** The row is the hub's mark for a replay over 100 KB (AC-88, 0003). */
  tooLarge: boolean;
}

/** What `match_replay` answered, read as the page shows it (AC-61). */
export type ReplayAnswer = { kind: 'replay'; replay: unknown } | { kind: 'too-large'; bytes: number } | { kind: 'gone' };

/** The hub's mark (D-126: exactly `tooLarge: true` and `bytes`, the copy of bot-ladder-worker's isTooLargeMark). */
export function isTooLargeMark(x: unknown): x is { tooLarge: true; bytes: number } {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return false;
  const keys = Object.keys(x).sort();
  const m = x as { tooLarge?: unknown; bytes?: unknown };
  return keys.length === 2 && keys[0] === 'bytes' && keys[1] === 'tooLarge' && m.tooLarge === true && Number.isSafeInteger(m.bytes) && (m.bytes as number) > 0;
}

export function readReplayAnswer(x: unknown): ReplayAnswer {
  if (x === null || x === undefined) return { kind: 'gone' };
  if (isTooLargeMark(x)) return { kind: 'too-large', bytes: x.bytes };
  return { kind: 'replay', replay: x };
}

export interface ClassLadder {
  id: string;
  name: string;
  role: 'teacher' | 'student';
  /** The teacher's only. */
  joinCode: string | null;
}

export interface Member {
  userId: string;
  handle: string | null;
  role: 'teacher' | 'student';
  joinedAt: string;
  entries: number;
}

export interface MyEntry {
  id: string;
  ladderId: string;
  botId: string;
  versionId: string;
  status: string;
  rejectReason: string | null;
  rating: number;
}

export interface Round {
  id: string;
  status: string;
  total: number;
  done: number;
  startedAt: string;
  finishedAt: string | null;
  note: string | null;
}

export interface AdminUser {
  userId: string;
  email: string;
  handle: string | null;
  /** Null for a person who set a display name without the page's sign-in (0004, CR-26). */
  firstSeen: string | null;
  lastSeen: string | null;
  bots: number;
  entries: number;
}

export interface AdminLadder {
  id: string;
  kind: 'public' | 'class';
  track: Track | null;
  name: string;
  teacher: string | null;
  entries: number;
  lastRound: string | null;
  lastStatus: string | null;
  lastDone: number | null;
  lastTotal: number | null;
  lastNote: string | null;
  lastStartedAt: string | null;
}

export type LockKind = 'handle' | 'bot_name' | 'note';

export interface AdminLock {
  kind: LockKind;
  targetId: string;
  email: string | null;
  botName: string | null;
  lockedAt: string;
}

export interface LadderStore {
  publicLadders(): Promise<Outcome<PublicLadder[]>>;
  /** A public ladder's standings by its track, or a class ladder's by its id (members, its teacher and admins). */
  standings(ladder: { kind: 'public'; track: Track } | { kind: 'class'; id: string }): Promise<Outcome<Standing[]>>;
  matches(ladderId: string, botId?: string): Promise<Outcome<LadderMatch[]>>;
  replay(matchId: string): Promise<Outcome<ReplayAnswer>>;
  // ---- signed in
  myClasses(userId: string): Promise<Outcome<ClassLadder[]>>;
  createClass(name: string): Promise<Outcome<{ id: string; joinCode: string }>>;
  joinClass(code: string): Promise<Outcome<string>>;
  rotateCode(ladderId: string): Promise<Outcome<string>>;
  deleteClass(ladderId: string): Promise<Outcome<void>>;
  members(ladderId: string): Promise<Outcome<Member[]>>;
  removeMember(ladderId: string, userId: string): Promise<Outcome<void>>;
  myEntries(): Promise<Outcome<MyEntry[]>>;
  /** The person's own bots' agent notes, by bot id (an empty note is none), to start the entry's note box (R5.1-9 (3)). */
  myNotes(userId: string): Promise<Outcome<Map<string, string>>>;
  enter(ladderId: string, versionId: string, note: string | null): Promise<Outcome<string>>;
  withdraw(entryId: string): Promise<Outcome<void>>;
  rounds(ladderId: string): Promise<Outcome<Round[]>>;
  // ---- admins
  /** Whether the person is a HintWise admin; a failure to ask is a failure, not a no (R5.1-7 (4)). */
  isAdmin(): Promise<Outcome<boolean>>;
  adminUsers(): Promise<Outcome<AdminUser[]>>;
  adminLadders(): Promise<Outcome<AdminLadder[]>>;
  adminLocks(): Promise<Outcome<AdminLock[]>>;
  adminHide(kind: LockKind | 'entry', id: string): Promise<Outcome<void>>;
  adminUnlock(kind: LockKind, id: string): Promise<Outcome<void>>;
  registerRunnerKey(sha256: string): Promise<Outcome<void>>;
}

interface StandingRow {
  rank: number | string;
  entry_id: string;
  status: string;
  handle: string | null;
  bot_name: string;
  version: number;
  rating: number | string;
  wins: number;
  draws: number;
  losses: number;
  rounds: number;
  agent_note: string | null;
  house: boolean;
  bot_id: string;
  version_id: string;
}

const standingOf = (r: StandingRow): Standing => ({
  rank: Number(r.rank),
  entryId: r.entry_id,
  status: r.status,
  handle: r.handle,
  botName: r.bot_name,
  version: r.version,
  rating: Number(r.rating),
  wins: r.wins,
  draws: r.draws,
  losses: r.losses,
  rounds: r.rounds,
  agentNote: r.agent_note,
  house: r.house,
  botId: r.bot_id,
  versionId: r.version_id,
});

interface MatchRow {
  match_id: string;
  round_id: string;
  map_id: string;
  seed: number | string;
  a_side_first: boolean;
  winner: 'a' | 'b' | 'draw';
  ticks: number;
  forfeit: 'a' | 'b' | 'both' | null;
  a_bot: string;
  a_handle: string | null;
  b_bot: string;
  b_handle: string | null;
  created_at: string;
  has_replay: boolean;
  a_bot_id: string;
  b_bot_id: string;
  replay_too_large?: boolean | null;
  a_house?: boolean | null;
  b_house?: boolean | null;
}

const matchOf = (r: MatchRow): LadderMatch => ({
  matchId: r.match_id,
  roundId: r.round_id,
  mapId: r.map_id,
  seed: Number(r.seed),
  aSideFirst: r.a_side_first !== false,
  winner: r.winner,
  ticks: r.ticks,
  forfeit: r.forfeit,
  aBot: r.a_bot,
  aHandle: r.a_handle,
  bBot: r.b_bot,
  bHandle: r.b_handle,
  aBotId: r.a_bot_id,
  bBotId: r.b_bot_id,
  aHouse: r.a_house === true,
  bHouse: r.b_house === true,
  createdAt: r.created_at,
  hasReplay: r.has_replay,
  tooLarge: r.replay_too_large === true,
});

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const map = <A, B>(o: Outcome<A>, f: (a: A) => B): Outcome<B> => (o.ok ? ok(f(o.value)) : o);
const none = (o: Outcome<unknown>): Outcome<void> => (o.ok ? ok(undefined) : o);

export function supabaseLadder(client: StoreClient): LadderStore {
  const rpc = <T>(fn: string, args?: Record<string, unknown>) => run<T>(client.rpc(fn, args));
  return {
    async publicLadders() {
      return map(await rpc<PublicLadder[]>('public_ladders'), (v) => v ?? []);
    },
    async standings(l) {
      const r = l.kind === 'public' ? await rpc<StandingRow[]>('public_standings', { p_track: l.track }) : await rpc<StandingRow[]>('class_standings', { p_ladder: l.id });
      return map(r, (v) => (v ?? []).map(standingOf));
    },
    async matches(ladderId, botId) {
      return map(await rpc<MatchRow[]>('ladder_matches', botId ? { p_ladder: ladderId, p_bot: botId } : { p_ladder: ladderId }), (v) => (v ?? []).map(matchOf));
    },
    async replay(matchId) {
      return map(await rpc<unknown>('match_replay', { p_match: matchId }), readReplayAnswer);
    },
    async myClasses(userId) {
      // A member may not read join_code (0004, CR-27): the teacher reads each code through class_join_code, at most
      // 5 calls (the limit of ladders one teaches).
      const ladders = await run<{ id: string; name: string; owner_id: string }[]>(client.from('ladders').select('id,name,owner_id').eq('kind', 'class').order('created_at'));
      if (!ladders.ok) return ladders;
      const taught = (ladders.value ?? []).filter((l) => l.owner_id === userId);
      const codes = await Promise.all(taught.map((l) => rpc<string>('class_join_code', { p_ladder: l.id })));
      // "Not found" for a ladder taught: it was deleted between the two reads (another tab), so it is left out; any
      // other failure fails the list (R5.F2-3).
      const gone = new Set(taught.filter((_l, i) => !codes[i].ok && (codes[i] as { message: string }).message === 'Not found').map((l) => l.id));
      const bad = codes.find((c) => !c.ok && c.message !== 'Not found');
      if (bad && !bad.ok) return bad;
      const code = new Map(taught.map((l, i) => [l.id, codes[i].ok ? ((codes[i] as { ok: true; value: string }).value ?? null) : null]));
      const kept = (ladders.value ?? []).filter((l) => !gone.has(l.id));
      return ok(kept.map((l) => ({ id: l.id, name: l.name, role: l.owner_id === userId ? ('teacher' as const) : ('student' as const), joinCode: l.owner_id === userId ? (code.get(l.id) ?? null) : null })));
    },
    async createClass(name) {
      const r = await rpc<{ ladder_id: string; join_code: string }[]>('create_class_ladder', { p_name: name });
      if (!r.ok) return r;
      const row = r.value?.[0];
      return row ? ok({ id: row.ladder_id, joinCode: row.join_code }) : { ok: false, message: 'Could not create the ladder: nothing came back.' };
    },
    async joinClass(code) {
      const r = await rpc<string>('join_ladder', { p_code: code });
      // join_ladder's only "not found" is the code's (P0002, which messageFor reads as "Not found").
      return !r.ok && r.message === 'Not found' ? { ok: false, message: 'No ladder has that code' } : r;
    },
    async rotateCode(ladderId) {
      return rpc<string>('rotate_code', { p_ladder: ladderId });
    },
    async deleteClass(ladderId) {
      return none(await rpc('delete_class_ladder', { p_ladder: ladderId }));
    },
    async members(ladderId) {
      const r = await rpc<{ user_id: string; handle: string | null; role: 'teacher' | 'student'; joined_at: string; entries: number }[]>('class_members', { p_ladder: ladderId });
      return map(r, (v) => (v ?? []).map((m) => ({ userId: m.user_id, handle: m.handle, role: m.role, joinedAt: m.joined_at, entries: m.entries })));
    },
    async removeMember(ladderId, userId) {
      return none(await rpc('remove_member', { p_ladder: ladderId, p_user: userId }));
    },
    async myEntries() {
      const r = await run<{ id: string; ladder_id: string; bot_id: string; version_id: string; status: string; reject_reason: string | null; rating: number | string }[]>(
        client.from('entries').select('id,ladder_id,bot_id,version_id,status,reject_reason,rating').order('created_at', { ascending: false }),
        'entries',
      );
      return map(r, (v) => (v ?? []).map((e) => ({ id: e.id, ladderId: e.ladder_id, botId: e.bot_id, versionId: e.version_id, status: e.status, rejectReason: e.reject_reason, rating: Number(e.rating) })));
    },
    async myNotes(userId) {
      const r = await run<{ id: string; agent_note: string | null }[]>(client.from('bots').select('id,agent_note').eq('owner_id', userId), 'bots');
      return map(r, (v) => new Map((v ?? []).filter((b) => b.agent_note).map((b) => [b.id, b.agent_note as string])));
    },
    async enter(ladderId, versionId, note) {
      return rpc<string>('enter_ladder', { p_ladder: ladderId, p_version: versionId, p_note: note });
    },
    async withdraw(entryId) {
      return none(await rpc('withdraw_entry', { p_entry: entryId }));
    },
    async rounds(ladderId) {
      const r = await rpc<{ id: string; status: string; total: number; done: number; started_at: string; finished_at: string | null; note: string | null }[]>('ladder_rounds', { p_ladder: ladderId });
      return map(r, (v) => (v ?? []).map((x) => ({ id: x.id, status: x.status, total: x.total, done: x.done, startedAt: x.started_at, finishedAt: x.finished_at, note: x.note })));
    },
    async isAdmin() {
      return map(await rpc<boolean>('is_admin'), (v) => v === true);
    },
    async adminUsers() {
      const r = await rpc<{ user_id: string; email: string; handle: string | null; first_seen: string | null; last_seen: string | null; bots: number; entries: number }[]>('admin_users');
      return map(r, (v) => (v ?? []).map((u) => ({ userId: u.user_id, email: u.email, handle: u.handle, firstSeen: u.first_seen, lastSeen: u.last_seen, bots: u.bots, entries: u.entries })));
    },
    async adminLadders() {
      const r = await rpc<
        {
          ladder_id: string;
          kind: 'public' | 'class';
          track: Track | null;
          name: string;
          teacher: string | null;
          entries: number;
          last_round: string | null;
          last_status: string | null;
          last_done: number | null;
          last_total: number | null;
          last_note: string | null;
          last_started_at: string | null;
        }[]
      >('admin_ladders');
      return map(r, (v) =>
        (v ?? []).map((l) => ({
          id: l.ladder_id,
          kind: l.kind,
          track: l.track,
          name: l.name,
          teacher: l.teacher,
          entries: l.entries,
          lastRound: l.last_round,
          lastStatus: l.last_status,
          lastDone: l.last_done,
          lastTotal: l.last_total,
          lastNote: l.last_note,
          lastStartedAt: l.last_started_at,
        })),
      );
    },
    async adminLocks() {
      const r = await rpc<{ kind: LockKind; target_id: string; email: string | null; bot_name: string | null; locked_at: string }[]>('admin_locks');
      return map(r, (v) => (v ?? []).map((l) => ({ kind: l.kind, targetId: l.target_id, email: l.email, botName: l.bot_name, lockedAt: l.locked_at })));
    },
    async adminHide(kind, id) {
      return none(await rpc('admin_hide', { p_kind: kind, p_id: id }));
    },
    async adminUnlock(kind, id) {
      return none(await rpc('admin_unlock', { p_kind: kind, p_id: id }));
    },
    async registerRunnerKey(sha256) {
      return none(await rpc('register_runner_key', { p_sha256: sha256 }));
    },
  };
}

// ---- The hub's admin routes (AC-53) ------------------------------------------------------------

/** The hub's mount (SPEC section 6, Hosts): the page calls it only for the admin's two buttons. */
export const HUB_URL = 'https://backend-hub-wk2e.onrender.com/bot-ladder';

export interface RoundProgress {
  id: string;
  roundId: string | null;
  ladderId: string;
  status: string;
  done: number;
  total: number;
  note: string | null;
}

/** "Run round now"'s answer: on a 409 the hub sends the running round's progress too, so the page can follow it (R5.1-7 (2)). */
export type AskAnswer = { ok: true; value: RoundProgress } | { ok: false; message: string; running?: RoundProgress };

export interface Hub {
  /** "Run round now": 202 with the progress, or the hub's words for a refusal (403, 409, 503 with Retry-After). */
  askRound(ladderId: string): Promise<AskAnswer>;
  progress(id: string): Promise<Outcome<RoundProgress>>;
  runnerKeyHash(): Promise<Outcome<string>>;
}

export const HUB_UNREACHABLE = 'Could not reach the hub. It may be starting; try again in a minute.';

/** The hub's routes with the admin's own token (`token` reads the current session's). */
export function hubClient(token: () => Promise<string | null>, fetcher: typeof fetch = (...a) => fetch(...a), base = HUB_URL): Hub {
  type Refusal = { ok: false; message: string; status?: number; data?: Record<string, unknown> | null };
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ ok: true; value: T } | Refusal> {
    const t = await token();
    if (!t) return { ok: false, message: 'Sign in again, then try once more.' };
    let res: Response;
    try {
      res = await fetcher(`${base}${path}`, {
        method,
        headers: { authorization: `Bearer ${t}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return { ok: false, message: HUB_UNREACHABLE };
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    if (res.ok && data) return { ok: true, value: data as T };
    const said = typeof data?.error === 'string' ? data.error : `The hub answered ${res.status}.`;
    const retry = res.headers.get('retry-after');
    return { ok: false, message: retry ? `${said} The hub asks to try again in ${retry} seconds.` : said, status: res.status, data };
  }
  const plain = <T>(r: { ok: true; value: T } | Refusal): Outcome<T> => (r.ok ? r : { ok: false, message: r.message });
  return {
    async askRound(ladderId) {
      const r = await call<RoundProgress>('POST', '/api/round', { ladderId });
      if (r.ok) return r;
      const d = r.data;
      // Only the running round's own progress is followed: the hub's other 409 carries the refused request (R5.2-2).
      const running = r.status === 409 && d && typeof d.id === 'string' && (d.status === 'queued' || d.status === 'running') ? (d as unknown as RoundProgress) : undefined;
      return running ? { ok: false, message: r.message, running } : { ok: false, message: r.message };
    },
    progress: async (id) => plain(await call<RoundProgress>('GET', `/api/round/${encodeURIComponent(id)}`)),
    async runnerKeyHash() {
      const r = await call<{ sha256?: unknown }>('GET', '/api/runner-key-hash');
      if (!r.ok) return plain(r);
      return typeof r.value.sha256 === 'string' && /^[0-9a-f]{64}$/.test(r.value.sha256) ? ok(r.value.sha256) : { ok: false, message: 'The hub sent no key hash.' };
    },
  };
}
