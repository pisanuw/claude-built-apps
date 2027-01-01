/**
 * What a signed-in person keeps in Bot Ladder (AC-30 to AC-37), through the app's schema and migration 0001's
 * policies, triggers and functions: the display name (`players`), bots and their versions, "Share source",
 * saved replays, the export and "Delete all my data". The limits are the database's (AC-32: 64 KB a source, 10
 * bots, 100 versions a bot, 20 new versions a day; 50 saved replays of at most 200 KB); the page checks the ones
 * it can before it asks, and shows the database's own words when the database refuses.
 *
 * Every call answers an Outcome and never throws, so a screen can show the reason in words.
 *
 * The client must be the person's own (src/lib/person-client.ts), not the page's shared one: the database acts for
 * whoever's token a request carries.
 */
import { sha256, utf8 } from '../core/sha256.ts';

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

/** The part of the Supabase client (bound to the app's schema) the store uses. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StoreClient = { from(table: string): any; rpc(fn: string, args?: Record<string, unknown>): any };

export const HANDLE_RULE = 'A display name is 3 to 20 letters, digits, _ and -.';
export const HANDLE_TAKEN = 'That display name is taken. Choose another.';
export const MAX_SOURCE_BYTES = 65_536;
export const SOURCE_TOO_LONG = "A bot's source can be at most 64 KB.";
export const NAME_RULE = 'A bot name is 1 to 40 characters, with no line breaks or other control characters.';
export const LABEL_RULE = 'A label is 1 to 80 characters, with no line breaks or other control characters.';
export const MAX_SAVED_REPLAY_BYTES = 204_800;
export const REPLAY_TOO_LARGE = 'This replay was too large to keep';
export const NO_CHANGES = 'No changes to save';
/**
 * Why a call was not sent (src/lib/person-client.ts). True of the one request it is about: an earlier request of the
 * same call may have gone. It does not say to reload: the page would then be the other person's, a second "Delete all
 * my data" would delete theirs, and the first person's unsaved code would be gone (D-37).
 */
export const SESSION_MOVED = 'This browser could not confirm the sign-in for this account, so the request was not sent. Someone else may have signed in here. Copy any code you have not saved, then check which account is signed in, at the top of the page, before you try again.';
/** Said after SESSION_MOVED when a save stopped between a new bot and its first version, and the bot could not be removed. */
export const emptyBotLeft = (name: string) => `Before that, an empty bot named "${name}" was made in My bots. It counts toward your 10 bots, and you can delete it there.`;

const HANDLE = /^[A-Za-z0-9_-]{3,20}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export function handleProblem(h: string): string | null {
  return HANDLE.test(h) ? null : HANDLE_RULE;
}
export function nameProblem(n: string): string | null {
  return n.length >= 1 && [...n].length <= 40 && !CONTROL.test(n) ? null : NAME_RULE;
}
export function labelProblem(l: string): string | null {
  return l.length >= 1 && [...l].length <= 80 && !CONTROL.test(l) ? null : LABEL_RULE;
}
export function sourceBytes(source: string): number {
  return utf8(source).length;
}
/** The size the database measures a saved replay by (`octet_length(replay::text)` of the text as sent, D-21). */
export function replayBytes(replay: unknown): number {
  return utf8(JSON.stringify(replay)).length;
}

export interface VersionInfo {
  id: string;
  version: number;
  createdAt: string;
  sourceSha256: string;
}

export interface BotSummary {
  id: string;
  name: string;
  shareSource: boolean;
  /** Newest first. */
  versions: VersionInfo[];
  /** "Not in a ladder", or each ladder the bot is in with the entry's status. */
  ladderStatus: string;
}

export interface SavedReplayInfo {
  id: string;
  label: string;
  createdAt: string;
}

export interface TaughtLadder {
  id: string;
  name: string;
  students: number;
}

export interface ExportFile {
  app: 'bot-ladder';
  exportedAt: string;
  displayName: string | null;
  bots: unknown[];
  versions: unknown[];
  savedReplays: unknown[];
  entries: unknown[];
  memberships: unknown[];
  teaching: unknown[];
  visits: unknown[];
}

interface PgError {
  code?: string;
  message?: string;
  details?: string | null;
}

/** The words for a refusal: the database's own for its limits (P0001), else by its code. */
export function messageFor(err: PgError | null | undefined, table = ''): string {
  if (!err) return 'Something went wrong. Try again.';
  const code = err.code ?? '';
  const msg = err.message ?? '';
  // supabase-js puts the error's name before the words.
  if (msg.endsWith(SESSION_MOVED)) return SESSION_MOVED;
  if (code === 'P0001') return msg.endsWith('.') ? msg : `${msg}.`;
  if (code === '23505' && table === 'players') return HANDLE_TAKEN;
  if (code === '23514') {
    if (table === 'players') return HANDLE_RULE;
    if (table === 'bot_versions') return SOURCE_TOO_LONG;
    if (table === 'bots') return NAME_RULE;
    // By the constraint's name: the message names the table, so it always holds the word "replay" (R2.1-8 (3)).
    if (table === 'saved_replays') return msg.includes('saved_replays_replay_check') ? REPLAY_TOO_LARGE : LABEL_RULE;
  }
  if (code === '42501' || code === 'PGRST301' || code === '401') return 'Sign in again, then try once more.';
  if (code === 'P0002' || code === 'PGRST116') return 'Not found';
  if (msg === 'Failed to fetch' || msg.startsWith('TypeError') || code === '') return 'Could not reach Bot Ladder. Check your connection and try again.';
  // Reads come here too, so the words do not say "save" (R2.1-8 (3)).
  return `Bot Ladder could not do that: ${msg}`;
}

type Res<T> = { data: T | null; error: PgError | null };

export async function run<T>(p: PromiseLike<Res<T>>, table = ''): Promise<Outcome<T>> {
  try {
    const { data, error } = await p;
    if (error) return { ok: false, message: messageFor(error, table) };
    return { ok: true, value: data as T };
  } catch (e) {
    return { ok: false, message: messageFor({ message: e instanceof Error ? e.message : String(e) }, table) };
  }
}

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = <T>(message: string): Outcome<T> => ({ ok: false, message });

export interface BotStore {
  readonly userId: string;
  displayName(): Promise<Outcome<string | null>>;
  setDisplayName(handle: string): Promise<Outcome<string>>;
  listBots(): Promise<Outcome<BotSummary[]>>;
  /** A version's source: the owner's own, a shared bot's, or a class teacher's (bot_source, AC-34). */
  readSource(versionId: string): Promise<Outcome<string>>;
  /** Creates a bot with version 1 (AC-31). */
  saveNewBot(name: string, source: string): Promise<Outcome<{ bot: { id: string; name: string }; version: VersionInfo }>>;
  /** Adds a version, or answers NO_CHANGES when the source is the newest version's (AC-31). */
  saveVersion(botId: string, source: string): Promise<Outcome<VersionInfo | 'unchanged'>>;
  /**
   * The bot's name when it is this person's own, else null: the bots table's row level security (bots_own) gives a
   * person their own rows only, so the row comes back for its owner and for nobody else, an admin included.
   */
  ownBotName(botId: string): Promise<Outcome<string | null>>;
  renameBot(botId: string, name: string): Promise<Outcome<string>>;
  setShareSource(botId: string, on: boolean): Promise<Outcome<boolean>>;
  deleteBot(botId: string): Promise<Outcome<void>>;
  listSavedReplays(): Promise<Outcome<SavedReplayInfo[]>>;
  saveReplay(label: string, replay: unknown): Promise<Outcome<SavedReplayInfo>>;
  openSavedReplay(id: string): Promise<Outcome<unknown>>;
  deleteSavedReplay(id: string): Promise<Outcome<void>>;
  exportData(now?: Date): Promise<Outcome<ExportFile>>;
  /** The class ladders this person teaches, which "Delete all my data" removes with their students' entries (AC-37). */
  taughtLadders(): Promise<Outcome<TaughtLadder[]>>;
  deleteMyData(): Promise<Outcome<void>>;
  touchVisit(): Promise<void>;
}

interface VersionRow {
  id: string;
  bot_id: string;
  version: number;
  created_at: string;
  source_sha256: string;
}

const versionOf = (r: VersionRow): VersionInfo => ({ id: r.id, version: r.version, createdAt: r.created_at, sourceSha256: r.source_sha256 });

export function supabaseStore(client: StoreClient, userId: string): BotStore {
  async function ladderNames(): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const pub = await run<{ id: string; name: string }[]>(client.rpc('public_ladders'));
    if (pub.ok) for (const l of pub.value ?? []) names.set(l.id, l.name);
    const mine = await run<{ id: string; name: string }[]>(client.from('ladders').select('id,name'));
    if (mine.ok) for (const l of mine.value ?? []) names.set(l.id, l.name);
    return names;
  }

  async function latestVersion(botId: string): Promise<Outcome<VersionRow | null>> {
    const r = await run<VersionRow[]>(client.from('bot_versions').select('id,bot_id,version,created_at,source_sha256').eq('bot_id', botId).order('version', { ascending: false }).limit(1), 'bot_versions');
    return r.ok ? ok(r.value?.[0] ?? null) : fail(r.message);
  }

  async function insertVersion(botId: string, source: string): Promise<Outcome<VersionInfo>> {
    const r = await run<VersionRow[]>(client.from('bot_versions').insert({ bot_id: botId, source }).select('id,bot_id,version,created_at,source_sha256'), 'bot_versions');
    if (!r.ok) return fail(r.message);
    const row = r.value?.[0];
    return row ? ok(versionOf(row)) : fail('Could not save: no version came back.');
  }

  return {
    userId,

    async displayName() {
      const r = await run<{ handle: string | null }[]>(client.from('players').select('handle').eq('user_id', userId), 'players');
      return r.ok ? ok(r.value?.[0]?.handle ?? null) : fail(r.message);
    },

    async setDisplayName(handle) {
      const h = handle.trim();
      const bad = handleProblem(h);
      if (bad) return fail(bad);
      const have = await run<{ user_id: string }[]>(client.from('players').select('user_id').eq('user_id', userId), 'players');
      if (!have.ok) return fail(have.message);
      const write = have.value?.length
        ? client.from('players').update({ handle: h }).eq('user_id', userId).select('handle')
        : client.from('players').insert({ handle: h }).select('handle');
      const r = await run<{ handle: string }[]>(write, 'players');
      return r.ok ? ok(r.value?.[0]?.handle ?? h) : fail(r.message);
    },

    async listBots() {
      const bots = await run<{ id: string; name: string; share_source: boolean; created_at: string }[]>(client.from('bots').select('id,name,share_source,created_at').order('created_at', { ascending: true }), 'bots');
      if (!bots.ok) return fail(bots.message);
      const versions = await run<VersionRow[]>(client.from('bot_versions').select('id,bot_id,version,created_at,source_sha256').order('version', { ascending: false }), 'bot_versions');
      if (!versions.ok) return fail(versions.message);
      const entries = await run<{ bot_id: string; ladder_id: string; status: string }[]>(client.from('entries').select('bot_id,ladder_id,status'), 'entries');
      if (!entries.ok) return fail(entries.message);
      const names = (entries.value ?? []).some((e) => e.status !== 'withdrawn') ? await ladderNames() : new Map<string, string>();
      return ok(
        (bots.value ?? []).map((b) => {
          const mine = (entries.value ?? []).filter((e) => e.bot_id === b.id && e.status !== 'withdrawn');
          return {
            id: b.id,
            name: b.name,
            shareSource: b.share_source,
            versions: (versions.value ?? []).filter((v) => v.bot_id === b.id).map(versionOf),
            ladderStatus: mine.length ? mine.map((e) => `${names.get(e.ladder_id) ?? 'A ladder'}: ${e.status}`).join('; ') : 'Not in a ladder',
          };
        }),
      );
    },

    async readSource(versionId) {
      return run<string>(client.rpc('bot_source', { p_version: versionId }));
    },

    async saveNewBot(name, source) {
      const n = name.trim();
      const bad = nameProblem(n);
      if (bad) return fail(bad);
      if (sourceBytes(source) > MAX_SOURCE_BYTES) return fail(SOURCE_TOO_LONG);
      const b = await run<{ id: string; name: string }[]>(client.from('bots').insert({ name: n }).select('id,name'), 'bots');
      if (!b.ok) return fail(b.message);
      const bot = b.value?.[0];
      if (!bot) return fail('Could not save: no bot came back.');
      const v = await insertVersion(bot.id, source);
      if (!v.ok) {
        // Nothing else changes (AC-32): a bot whose first version was refused is removed again.
        const removed = await run(client.from('bots').delete().eq('id', bot.id), 'bots');
        return fail(v.message === SESSION_MOVED && !removed.ok ? `${v.message} ${emptyBotLeft(bot.name)}` : v.message);
      }
      return ok({ bot, version: v.value });
    },

    async saveVersion(botId, source) {
      if (sourceBytes(source) > MAX_SOURCE_BYTES) return fail(SOURCE_TOO_LONG);
      const last = await latestVersion(botId);
      if (!last.ok) return fail(last.message);
      if (last.value && last.value.source_sha256 === sha256(source)) return ok('unchanged' as const);
      return insertVersion(botId, source);
    },

    async ownBotName(botId) {
      const r = await run<{ name: string }[]>(client.from('bots').select('name').eq('id', botId), 'bots');
      return r.ok ? ok(r.value?.[0]?.name ?? null) : fail(r.message);
    },

    async renameBot(botId, name) {
      const n = name.trim();
      const bad = nameProblem(n);
      if (bad) return fail(bad);
      const r = await run<{ name: string }[]>(client.from('bots').update({ name: n }).eq('id', botId).select('name'), 'bots');
      if (!r.ok) return fail(r.message);
      return r.value?.length ? ok(r.value[0].name) : fail('Not found');
    },

    async setShareSource(botId, on) {
      const r = await run<{ share_source: boolean }[]>(client.from('bots').update({ share_source: on }).eq('id', botId).select('share_source'), 'bots');
      if (!r.ok) return fail(r.message);
      return r.value?.length ? ok(r.value[0].share_source) : fail('Not found');
    },

    async deleteBot(botId) {
      // Its versions, entries and the matches they played go with it (foreign keys with on delete cascade, AC-33).
      const r = await run<{ id: string }[]>(client.from('bots').delete().eq('id', botId).select('id'), 'bots');
      if (!r.ok) return fail(r.message);
      return r.value?.length ? ok(undefined) : fail('Not found');
    },

    async listSavedReplays() {
      const r = await run<{ id: string; label: string; created_at: string }[]>(client.from('saved_replays').select('id,label,created_at').order('created_at', { ascending: false }), 'saved_replays');
      return r.ok ? ok((r.value ?? []).map((x) => ({ id: x.id, label: x.label, createdAt: x.created_at }))) : fail(r.message);
    },

    async saveReplay(label, replay) {
      const l = label.trim();
      const bad = labelProblem(l);
      if (bad) return fail(bad);
      if (replayBytes(replay) > MAX_SAVED_REPLAY_BYTES) return fail(REPLAY_TOO_LARGE);
      const r = await run<{ id: string; label: string; created_at: string }[]>(client.from('saved_replays').insert({ label: l, replay }).select('id,label,created_at'), 'saved_replays');
      if (!r.ok) return fail(r.message);
      const row = r.value?.[0];
      return row ? ok({ id: row.id, label: row.label, createdAt: row.created_at }) : fail('Could not save: no replay came back.');
    },

    async openSavedReplay(id) {
      const r = await run<{ replay: unknown }[]>(client.from('saved_replays').select('replay').eq('id', id), 'saved_replays');
      if (!r.ok) return fail(r.message);
      return r.value?.length ? ok(r.value[0].replay) : fail('Not found');
    },

    async deleteSavedReplay(id) {
      const r = await run<{ id: string }[]>(client.from('saved_replays').delete().eq('id', id).select('id'), 'saved_replays');
      if (!r.ok) return fail(r.message);
      return r.value?.length ? ok(undefined) : fail('Not found');
    },

    async exportData(now = new Date()) {
      // Each read is the owner's own through the select policies (row level security), so nothing of another person comes back.
      const reads = await Promise.all([
        run<{ handle: string | null }[]>(client.from('players').select('handle,created_at').eq('user_id', userId)),
        run<unknown[]>(client.from('bots').select('id,name,share_source,track,agent_note,created_at').order('created_at')),
        run<unknown[]>(client.from('bot_versions').select('id,bot_id,version,source,source_sha256,created_at').order('created_at')),
        run<unknown[]>(client.from('saved_replays').select('id,label,replay,created_at').order('created_at')),
        run<unknown[]>(client.from('entries').select('id,ladder_id,bot_id,version_id,status,reject_reason,rating,wins,draws,losses,rounds,created_at').order('created_at')),
        run<unknown[]>(client.from('ladder_members').select('ladder_id,role,joined_at').eq('user_id', userId)),
        run<{ id: string }[]>(client.from('ladders').select('id,name,created_at').eq('owner_id', userId)),
        run<unknown[]>(client.from('visits').select('first_seen,last_seen').eq('user_id', userId)),
      ]);
      const bad = reads.find((r) => !r.ok);
      if (bad && !bad.ok) return fail(bad.message);
      const v = reads.map((r) => (r.ok ? (r.value ?? []) : [])) as unknown[][];
      // The join code of each ladder one teaches, through the teacher's own function (0004, CR-27).
      const codes = await Promise.all((v[6] as { id: string }[]).map((l) => run<string>(client.rpc('class_join_code', { p_ladder: l.id }))));
      // A ladder deleted between the reads answers "Not found" and is left out; any other failure fails the export (R5.F2-3).
      const noCode = codes.find((c) => !c.ok && c.message !== 'Not found');
      if (noCode && !noCode.ok) return fail(noCode.message);
      v[6] = (v[6] as { id: string }[]).flatMap((l, i) => (codes[i].ok ? [{ ...l, join_code: codes[i].value }] : []));
      return ok({
        app: 'bot-ladder' as const,
        exportedAt: now.toISOString(),
        displayName: (v[0][0] as { handle: string | null } | undefined)?.handle ?? null,
        bots: v[1],
        versions: v[2],
        savedReplays: v[3],
        entries: v[4],
        memberships: v[5],
        teaching: v[6],
        visits: v[7],
      });
    },

    async taughtLadders() {
      const ladders = await run<{ id: string; name: string }[]>(client.from('ladders').select('id,name').eq('owner_id', userId).eq('kind', 'class'));
      if (!ladders.ok) return fail(ladders.message);
      const out: TaughtLadder[] = [];
      for (const l of ladders.value ?? []) {
        // A count that cannot be read fails the whole answer: the confirmation must say what goes (R2.1-7).
        const members = await run<{ role: string }[]>(client.rpc('class_members', { p_ladder: l.id }));
        if (!members.ok) return fail(members.message);
        out.push({ id: l.id, name: l.name, students: (members.value ?? []).filter((m) => m.role === 'student').length });
      }
      return ok(out);
    },

    async deleteMyData() {
      const r = await run(client.rpc('delete_my_data'));
      return r.ok ? ok(undefined) : fail(r.message);
    },

    async touchVisit() {
      await run(client.rpc('touch_visit'));
    },
  };
}

/** The export as a file name and its text (AC-36). */
export function exportFile(data: ExportFile): { name: string; text: string } {
  return { name: `bot-ladder-export-${data.exportedAt.slice(0, 10)}.json`, text: `${JSON.stringify(data, null, 2)}\n` };
}

export { sha256 };
