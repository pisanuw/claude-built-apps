/**
 * Saved models behind one interface (AC-54; docs/platform.md, section 5): an
 * in-memory implementation for the tests and the page's own tests, and a
 * Supabase one over the schema `app_brick_by_constraint` of migration 0001
 * for the live site. Both apply the same limits (AC-20, AC-21), so a test of
 * one is a test of the other's rules: the in-memory one checks them itself,
 * the Supabase one lets the database refuse and passes its sentence on.
 *
 * A repository is one person's: the in-memory one is made for a person id;
 * the Supabase one acts with the token its client sends, and row level
 * security keeps every call to that token's person's rows, so it never sends a
 * user id. The client must therefore be that person's own
 * (src/lib/person-client.ts), not the page's shared one.
 */
import type { AppClient } from './supabase';

export type SourceKind = 'sample' | 'vox' | 'picture' | 'drawn';
export const SOURCE_KINDS: readonly SourceKind[] = ['sample', 'vox', 'picture', 'drawn'];

/** What a model's `settings` and `metrics` hold: a flat object of strings and numbers. */
export type Flat = Readonly<Record<string, string | number>>;

/** The fields a Save writes. */
export interface ModelFields {
  readonly name: string;
  readonly source: SourceKind;
  /** The layer text. */
  readonly voxels: string;
  /** The canonical brick text, or '' for a model saved without bricks. */
  readonly bricks: string;
  readonly settings: Flat;
  readonly metrics: Flat;
}

/** A row of "My models": no voxels and no bricks, which can be large. */
export interface ModelSummary {
  readonly id: string;
  readonly name: string;
  readonly source: SourceKind;
  readonly metrics: Flat;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The link code while the model is shared. */
  readonly shareCode: string | null;
}

export interface SavedModel extends ModelSummary {
  readonly voxels: string;
  readonly bricks: string;
  readonly settings: Flat;
}

/** What an owner's Save may change (AC-20): not how it was made. */
export type ModelUpdate = Partial<Omit<ModelFields, 'source'>>;

/** "Export my data" (AC-64), as the repository reads it. */
export interface PersonData {
  readonly visit: { readonly firstSeen: string; readonly lastSeen: string } | null;
  readonly sharingBlockedAt: string | null;
  readonly models: readonly SavedModel[];
}

export interface ModelRepository {
  /** The person's models, the newest saved first. */
  list(): Promise<ModelSummary[]>;
  /** One model with its voxels and bricks; null when it is not (or no longer) the person's. */
  get(id: string): Promise<SavedModel | null>;
  create(fields: ModelFields): Promise<SavedModel>;
  /** Changes only the fields AC-20 allows; a model that is gone is a RepoError with code `gone`. */
  update(id: string, fields: ModelUpdate): Promise<SavedModel>;
  remove(id: string): Promise<void>;
  /** The model's link code, new or the one it has (`share_model`). */
  share(id: string): Promise<string>;
  /** Stops the model's link (`unshare_model`). */
  unshare(id: string): Promise<void>;
  /** The first and last use (`touch_visit`, AC-66). */
  touchVisit(): Promise<void>;
  /** Everything kept for the person, for "Export my data" (AC-64). */
  personData(): Promise<PersonData>;
  /** "Delete all my data" (`delete_my_data`): how many models and shares went. */
  deleteMyData(): Promise<{ models: number; shares: number }>;
}

/**
 * What a share link reads (`shared_model`, AC-60), as the database sends it. Nothing in it is trusted: the page
 * checks every field before it shows any (AC-61, `readSharedPayload` in src/ui/shared-view.ts).
 */
export interface SharedRow {
  readonly name: unknown;
  readonly voxels: unknown;
  readonly bricks: unknown;
  readonly metrics: unknown;
  readonly settings: unknown;
  readonly createdAt: unknown;
}

/** Reads a shared model by its code, signed in or not; null for an unknown, stopped or blocked code (one answer for all three). */
export interface SharedReader {
  shared(code: string): Promise<SharedRow | null>;
}

/** A person as the admin page lists them (`admin_users`, AC-65). */
export interface AdminPerson {
  readonly userId: string;
  readonly email: string;
  readonly name: string | null;
  readonly firstSeen: string | null;
  readonly lastSeen: string | null;
  readonly models: number;
  readonly shares: number;
  readonly sharingBlocked: boolean;
}

/** A live share as the admin page lists it (`admin_shares`). */
export interface AdminShare {
  readonly code: string;
  readonly modelName: string;
  readonly ownerEmail: string;
  readonly createdAt: string;
}

/** The admin functions (AC-65); each refuses a non-admin in the database itself. */
export interface AdminRepository {
  isAdmin(): Promise<boolean>;
  users(): Promise<AdminPerson[]>;
  shares(): Promise<AdminShare[]>;
  /** Stops every link of the code's owner and switches their sharing off; false for a code that is gone. */
  blockShare(code: string): Promise<boolean>;
  /** "Allow sharing again"; false when the person was not blocked. */
  unblock(userId: string): Promise<boolean>;
}

/**
 * A refused or failed call. `message` is the database's own sentence when it
 * is one for people (the 30-model limit, sharing switched off; errcode P0001),
 * else a short description; `code` says which.
 */
export class RepoError extends Error {
  constructor(
    message: string,
    readonly code: 'refused' | 'gone' | 'failed',
  ) {
    super(message);
    this.name = 'RepoError';
  }
}

/** Why a call was not sent. True of the one request it is about: an earlier request of the same call may have gone. */
export const SESSION_MOVED = 'This browser could not confirm the sign-in for this account, so the request was not sent.';

/** A request for one person that was not sent, because this tab's session is someone else's, nobody's or unreadable. */
export class SessionMoved extends RepoError {
  constructor() {
    super(SESSION_MOVED, 'failed');
    this.name = 'SessionMoved';
  }
}

// ---- The limits of AC-20 and AC-21, as the database has them ------------------------------------

export const MAX_MODELS = 30;
export const LIMIT_SENTENCE = 'You have 30 saved models. Delete one to save another.';
export const BLOCKED_SENTENCE = 'Sharing is switched off for your account.';
export const MAX_VOXELS = 150_000;
export const MAX_BRICKS = 300_000;
/** `pg_column_size` of a jsonb object; the in-memory check uses its JSON text, which is never shorter for these flat objects. */
export const MAX_JSON_BYTES = 1000;

/** Control characters (as Postgres's `[[:cntrl:]]`). */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The first rule of AC-20 a model's fields break, or null. */
export function fieldsProblem(f: Partial<ModelFields>): string | null {
  if (f.name !== undefined && (typeof f.name !== 'string' || [...f.name].length < 1 || [...f.name].length > 60 || CONTROL.test(f.name))) return 'name';
  if (f.source !== undefined && !SOURCE_KINDS.includes(f.source)) return 'source';
  if (f.voxels !== undefined && (typeof f.voxels !== 'string' || f.voxels.length > MAX_VOXELS)) return 'voxels';
  if (f.bricks !== undefined && (typeof f.bricks !== 'string' || f.bricks.length > MAX_BRICKS)) return 'bricks';
  for (const k of ['settings', 'metrics'] as const) {
    const v = f[k];
    if (v === undefined) continue;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return k;
    if (new TextEncoder().encode(JSON.stringify(v)).length > MAX_JSON_BYTES) return k;
  }
  return null;
}

/** 16 hexadecimal characters of 64 random bits, as `encode(gen_random_bytes(8), 'hex')`. */
export function newShareCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- In memory -------------------------------------------------------------------------------------

interface MemRow {
  id: string;
  user: string;
  name: string;
  source: SourceKind;
  voxels: string;
  bricks: string;
  settings: Flat;
  metrics: Flat;
  createdAt: string;
  updatedAt: string;
}

/**
 * Every person's rows in one place, as the database holds them: `forPerson`
 * gives one person's repository, which sees and changes only that person's
 * rows. `block` stands in for an admin's `admin_block_share`.
 */
export class MemoryModels {
  readonly rows = new Map<string, MemRow>();
  /** Link code by model id. */
  readonly shares = new Map<string, string>();
  readonly visits = new Map<string, { firstSeen: string; lastSeen: string }>();
  readonly blocks = new Map<string, string>();
  /** People in `platform.admins`. */
  readonly admins = new Set<string>();
  /** Each person's email and name (auth.users and platform.profiles), for the admin page. */
  readonly people = new Map<string, { email: string; name: string | null }>();
  private seq = 0;

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
  ) {}

  /** An admin switches the person's sharing off (their links stop). */
  block(user: string): void {
    for (const [id, row] of this.rows) if (row.user === user) this.shares.delete(id);
    if (!this.blocks.has(user)) this.blocks.set(user, this.now().toISOString());
  }

  /** The person's model behind a code, while it is shared and its owner not blocked (`shared_model`). */
  sharedRow(code: string): MemRow | null {
    for (const [id, c] of this.shares) {
      if (c !== code) continue;
      const row = this.rows.get(id);
      return row && !this.blocks.has(row.user) ? { ...row } : null;
    }
    return null;
  }

  /** `shared_model` for anyone: the row's public fields only. */
  sharedReader(): SharedReader {
    return {
      shared: async (code) => {
        const r = this.sharedRow(code);
        return r ? { name: r.name, voxels: r.voxels, bricks: r.bricks, metrics: { ...r.metrics }, settings: { ...r.settings }, createdAt: r.createdAt } : null;
      },
    };
  }

  /** The admin functions as `user` calls them: refused (42501) unless the user is an admin. */
  adminFor(user: string): AdminRepository {
    const need = (): void => {
      if (!this.admins.has(user)) throw new RepoError('permission denied', 'refused');
    };
    return {
      isAdmin: async () => this.admins.has(user),
      users: async () => {
        need();
        const ids = new Set<string>([...this.visits.keys(), ...[...this.rows.values()].map((r) => r.user), ...this.blocks.keys()]);
        const list = [...ids].map((id): AdminPerson => {
          const v = this.visits.get(id);
          const rows = [...this.rows.values()].filter((r) => r.user === id);
          return {
            userId: id,
            email: this.people.get(id)?.email ?? '',
            name: this.people.get(id)?.name ?? null,
            firstSeen: v?.firstSeen ?? null,
            lastSeen: v?.lastSeen ?? null,
            models: rows.length,
            shares: rows.filter((r) => this.shares.has(r.id)).length,
            sharingBlocked: this.blocks.has(id),
          };
        });
        return list.sort((a, b) => (b.lastSeen ?? '').localeCompare(a.lastSeen ?? '') || a.email.localeCompare(b.email));
      },
      shares: async () => {
        need();
        const out: AdminShare[] = [];
        for (const [id, code] of this.shares) {
          const r = this.rows.get(id);
          if (!r || this.blocks.has(r.user)) continue;
          out.push({ code, modelName: r.name, ownerEmail: this.people.get(r.user)?.email ?? '', createdAt: r.createdAt });
        }
        return out;
      },
      blockShare: async (code) => {
        need();
        for (const [id, c] of this.shares) {
          if (c !== code) continue;
          this.block(this.rows.get(id)!.user);
          return true;
        }
        return false;
      },
      unblock: async (userId) => {
        need();
        if (!this.blocks.delete(userId)) return false;
        for (const [id, r] of this.rows) if (r.user === userId) this.shares.delete(id);
        return true;
      },
    };
  }

  forPerson(user: string): ModelRepository {
    const own = (id: string): MemRow | null => {
      const r = this.rows.get(id);
      return r && r.user === user ? r : null;
    };
    const summary = (r: MemRow): ModelSummary => ({
      id: r.id,
      name: r.name,
      source: r.source,
      metrics: { ...r.metrics },
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      shareCode: this.shares.get(r.id) ?? null,
    });
    const full = (r: MemRow): SavedModel => ({ ...summary(r), voxels: r.voxels, bricks: r.bricks, settings: { ...r.settings } });
    const check = (f: Partial<ModelFields>): void => {
      const p = fieldsProblem(f);
      if (p) throw new RepoError(`The model's ${p} is not allowed.`, 'refused');
    };
    return {
      list: async () => {
        return [...this.rows.values()]
          .filter((r) => r.user === user)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
          .map(summary);
      },
      get: async (id) => {
        const r = own(id);
        return r ? full(r) : null;
      },
      create: async (f) => {
        check(f);
        if ([...this.rows.values()].filter((r) => r.user === user).length >= MAX_MODELS) throw new RepoError(LIMIT_SENTENCE, 'refused');
        this.seq += 1;
        const at = this.now().toISOString();
        const id = `00000000-0000-4000-8000-${this.seq.toString(16).padStart(12, '0')}`;
        const row: MemRow = { id, user, name: f.name, source: f.source, voxels: f.voxels, bricks: f.bricks, settings: { ...f.settings }, metrics: { ...f.metrics }, createdAt: at, updatedAt: at };
        this.rows.set(id, row);
        return full(row);
      },
      update: async (id, f) => {
        const allowed: ModelUpdate = {};
        for (const k of ['name', 'voxels', 'bricks', 'settings', 'metrics'] as const) if (f[k] !== undefined) Object.assign(allowed, { [k]: f[k] });
        check(allowed);
        const r = own(id);
        if (!r) throw new RepoError('This model is no longer in your account.', 'gone');
        Object.assign(r, allowed, { updatedAt: this.now().toISOString() });
        return full(r);
      },
      remove: async (id) => {
        if (!own(id)) return;
        this.rows.delete(id);
        this.shares.delete(id);
      },
      share: async (id) => {
        if (!own(id)) throw new RepoError('permission denied', 'refused');
        if (this.blocks.has(user)) throw new RepoError(BLOCKED_SENTENCE, 'refused');
        let code = this.shares.get(id);
        if (!code) {
          code = newShareCode(this.random);
          this.shares.set(id, code);
        }
        return code;
      },
      unshare: async (id) => {
        if (!own(id)) throw new RepoError('permission denied', 'refused');
        this.shares.delete(id);
      },
      touchVisit: async () => {
        const at = this.now();
        const v = this.visits.get(user);
        if (!v) this.visits.set(user, { firstSeen: at.toISOString(), lastSeen: at.toISOString() });
        else if (at.getTime() - Date.parse(v.lastSeen) > 3_600_000) v.lastSeen = at.toISOString();
      },
      personData: async () => {
        const v = this.visits.get(user);
        const models = [...this.rows.values()].filter((r) => r.user === user).map(full);
        return { visit: v ? { ...v } : null, sharingBlockedAt: this.blocks.get(user) ?? null, models };
      },
      deleteMyData: async () => {
        let models = 0;
        let shares = 0;
        for (const [id, r] of [...this.rows]) {
          if (r.user !== user) continue;
          if (this.shares.delete(id)) shares += 1;
          this.rows.delete(id);
          models += 1;
        }
        this.visits.delete(user);
        return { models, shares };
      },
    };
  }
}

// ---- Supabase ----------------------------------------------------------------------------------------

/** The part of the client this uses: tables of the app's schema and its functions. */
export type ModelsClient = Pick<AppClient, 'from' | 'rpc'>;

interface DbRow {
  id: string;
  name: string;
  source_kind: SourceKind;
  voxels?: string;
  bricks?: string;
  settings?: Flat;
  metrics: Flat;
  created_at: string;
  updated_at: string;
}

const SUMMARY_COLUMNS = 'id,name,source_kind,metrics,created_at,updated_at';
const FULL_COLUMNS = `${SUMMARY_COLUMNS},voxels,bricks,settings`;

/**
 * A database error as a RepoError: P0001 carries a sentence for people (AC-20, AC-21). A request the person's client
 * refused to send comes back from supabase-js as an error too, its message after the error's name.
 */
function fail(e: { code?: string; message?: string } | null | undefined): RepoError {
  if (e?.message?.endsWith(SESSION_MOVED)) return new SessionMoved();
  if (e?.code === 'P0001' && e.message) return new RepoError(e.message, 'refused');
  if (e?.code === '42501') return new RepoError('permission denied', 'refused');
  return new RepoError(e?.message || 'The database did not answer.', 'failed');
}

const flat = (x: unknown): Flat => (typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Flat) : {});

function toSummary(r: DbRow, code: string | null): ModelSummary {
  return { id: r.id, name: r.name, source: r.source_kind, metrics: flat(r.metrics), createdAt: r.created_at, updatedAt: r.updated_at, shareCode: code };
}

function toSaved(r: DbRow, code: string | null): SavedModel {
  return { ...toSummary(r, code), voxels: r.voxels ?? '', bricks: r.bricks ?? '', settings: flat(r.settings) };
}

export class SupabaseModels implements ModelRepository {
  constructor(private readonly client: ModelsClient) {}

  private async codes(): Promise<Map<string, string>> {
    const { data, error } = await this.client.from('shares').select('code,model_id');
    if (error) throw fail(error);
    return new Map(((data ?? []) as { code: string; model_id: string }[]).map((s) => [s.model_id, s.code]));
  }

  async list(): Promise<ModelSummary[]> {
    const { data, error } = await this.client.from('models').select(SUMMARY_COLUMNS).order('updated_at', { ascending: false });
    if (error) throw fail(error);
    const codes = await this.codes();
    return ((data ?? []) as unknown as DbRow[]).map((r) => toSummary(r, codes.get(r.id) ?? null));
  }

  async get(id: string): Promise<SavedModel | null> {
    const { data, error } = await this.client.from('models').select(FULL_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw fail(error);
    if (!data) return null;
    const codes = await this.codes();
    return toSaved(data as unknown as DbRow, codes.get(id) ?? null);
  }

  async create(f: ModelFields): Promise<SavedModel> {
    const { data, error } = await this.client
      .from('models')
      .insert({ name: f.name, source_kind: f.source, voxels: f.voxels, bricks: f.bricks, settings: f.settings, metrics: f.metrics })
      .select(FULL_COLUMNS)
      .single();
    if (error) throw fail(error);
    return toSaved(data as unknown as DbRow, null);
  }

  async update(id: string, f: ModelUpdate): Promise<SavedModel> {
    const patch: Record<string, unknown> = {};
    for (const k of ['name', 'voxels', 'bricks', 'settings', 'metrics'] as const) if (f[k] !== undefined) patch[k] = f[k];
    const { data, error } = await this.client.from('models').update(patch).eq('id', id).select(FULL_COLUMNS);
    if (error) throw fail(error);
    const row = ((data ?? []) as unknown as DbRow[])[0];
    if (!row) throw new RepoError('This model is no longer in your account.', 'gone');
    const codes = await this.codes();
    return toSaved(row, codes.get(id) ?? null);
  }

  async remove(id: string): Promise<void> {
    const { error } = await this.client.from('models').delete().eq('id', id);
    if (error) throw fail(error);
  }

  async share(id: string): Promise<string> {
    const { data, error } = await this.client.rpc('share_model', { p_model: id });
    if (error) throw fail(error);
    if (typeof data !== 'string') throw new RepoError('No link code came back.', 'failed');
    return data;
  }

  async unshare(id: string): Promise<void> {
    const { error } = await this.client.rpc('unshare_model', { p_model: id });
    if (error) throw fail(error);
  }

  async touchVisit(): Promise<void> {
    const { error } = await this.client.rpc('touch_visit');
    if (error) throw fail(error);
  }

  async personData(): Promise<PersonData> {
    const [models, visit, block, codes] = await Promise.all([
      this.client.from('models').select(FULL_COLUMNS).order('created_at', { ascending: true }),
      this.client.from('visits').select('first_seen,last_seen').maybeSingle(),
      this.client.from('share_blocks').select('blocked_at').maybeSingle(),
      this.codes(),
    ]);
    for (const r of [models, visit, block]) if (r.error) throw fail(r.error);
    const v = visit.data as { first_seen: string; last_seen: string } | null;
    const b = block.data as { blocked_at: string } | null;
    return {
      visit: v ? { firstSeen: v.first_seen, lastSeen: v.last_seen } : null,
      sharingBlockedAt: b ? b.blocked_at : null,
      models: ((models.data ?? []) as unknown as DbRow[]).map((r) => toSaved(r, codes.get(r.id) ?? null)),
    };
  }

  async deleteMyData(): Promise<{ models: number; shares: number }> {
    const { data, error } = await this.client.rpc('delete_my_data');
    if (error) throw fail(error);
    const row = (Array.isArray(data) ? data[0] : data) as { models?: unknown; shares?: unknown } | undefined;
    return { models: Number(row?.models ?? 0), shares: Number(row?.shares ?? 0) };
  }
}

/** `shared_model` through the Data API, with the anon key or the person's token (AC-60). */
export class SupabaseShared implements SharedReader {
  constructor(private readonly client: Pick<AppClient, 'rpc'>) {}

  async shared(code: string): Promise<SharedRow | null> {
    const { data, error } = await this.client.rpc('shared_model', { p_code: code });
    if (error) throw fail(error);
    // An empty list is the one "no such link" answer; anything else that is not a list of rows is unreadable, not
    // "not found" (m5b's observation 3): its fields come out undefined, which the shared page refuses.
    if (Array.isArray(data) && data.length === 0) return null;
    const first: unknown = Array.isArray(data) ? data[0] : undefined;
    const row = (first !== null && typeof first === 'object' && !Array.isArray(first) ? first : {}) as Record<string, unknown>;
    return { name: row.name, voxels: row.voxels, bricks: row.bricks, metrics: row.metrics, settings: row.settings, createdAt: row.created_at };
  }
}

const text = (x: unknown): string => (typeof x === 'string' ? x : '');
const textOrNull = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const count = (x: unknown): number => (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? x : 0);

/** The admin functions through the Data API; the database refuses a non-admin (42501). */
export class SupabaseAdmin implements AdminRepository {
  constructor(private readonly client: Pick<AppClient, 'rpc'>) {}

  private async rows(fn: string, args?: Record<string, unknown>): Promise<Record<string, unknown>[]> {
    const { data, error } = await this.client.rpc(fn, args);
    if (error) throw fail(error);
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  }

  async isAdmin(): Promise<boolean> {
    const { data, error } = await this.client.rpc('is_admin');
    if (error) throw fail(error);
    return data === true;
  }

  async users(): Promise<AdminPerson[]> {
    return (await this.rows('admin_users')).map((r) => ({
      userId: text(r.user_id),
      email: text(r.email),
      name: textOrNull(r.name),
      firstSeen: textOrNull(r.first_seen),
      lastSeen: textOrNull(r.last_seen),
      models: count(r.models),
      shares: count(r.shares),
      sharingBlocked: r.sharing_blocked === true,
    }));
  }

  async shares(): Promise<AdminShare[]> {
    return (await this.rows('admin_shares')).map((r) => ({ code: text(r.code), modelName: text(r.model_name), ownerEmail: text(r.owner_email), createdAt: text(r.created_at) }));
  }

  async blockShare(code: string): Promise<boolean> {
    const { data, error } = await this.client.rpc('admin_block_share', { p_code: code });
    if (error) throw fail(error);
    return data === true;
  }

  async unblock(userId: string): Promise<boolean> {
    const { data, error } = await this.client.rpc('admin_unblock', { p_user: userId });
    if (error) throw fail(error);
    return data === true;
  }
}

/**
 * Before every call, checks that this tab's client holds this person's session. The page has one sign-in client, whose
 * session follows whoever is signed in now, so a check made once would not hold for the next call. A tab that hears
 * another tab's sign-in can learn of the person before its client has the token (M5a-O1), so it asks `sessionUser` up
 * to `tries` times, `pauseMs` apart; if the session is still not this person's, the call is not made and throws
 * SessionMoved. The session can also change after this check: src/lib/person-client.ts checks each request as it is sent.
 */
export function waitForSession<T extends object>(repo: T, personId: string, sessionUser: () => Promise<string | null>, pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 20, pauseMs = 50): T {
  const until = async (): Promise<void> => {
    for (let i = 0; i < tries; i += 1) {
      if (i > 0) await pause(pauseMs);
      if ((await sessionUser().catch(() => null)) === personId) return;
    }
    throw new SessionMoved();
  };
  return new Proxy(repo, {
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
