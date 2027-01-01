/**
 * Shops, checks, order scans, seed inboxes, Shopify connections and canary orders behind the template's Repository interface: Supabase
 * tables `shops` and `checks` when signed in, memory otherwise (signed out,
 * tests, `vite preview` and the Playwright walkthrough).
 */
import { InMemoryRepository, SupabaseRepository, type Repository } from '../lib/repository';
import type { AppClient } from '../lib/supabase';
import type { ScanSummary } from '../core/orders';
import type { SeedWhere } from '../core/seedwhere';
import type { Baseline, CheckReport, Placement, Verdict } from '../core/types';

export interface ShopRow {
  id: string;
  name: string;
  delivery_app: string;
  baseline: Baseline | null;
  created_at: string;
  updated_at?: string;
}

export interface CheckRow {
  id: string;
  shop_id: string;
  created_at: string;
  verdict: Verdict;
  placement: Placement;
  subject: string;
  report: CheckReport;
}

/** What the history list shows: no report, so a long history stays light. */
export type CheckSummary = Omit<CheckRow, 'report'>;

export const HISTORY_LIMIT = 50;

export interface CheckStore {
  /** The newest checks of one shop, newest first, without their reports. */
  summaries(shopId: string, limit?: number): Promise<CheckSummary[]>;
  get(id: string): Promise<CheckRow | undefined>;
  put(row: CheckRow): Promise<CheckRow>;
  remove(id: string): Promise<void>;
}

export class MemoryCheckStore implements CheckStore {
  private readonly repo = new InMemoryRepository<CheckRow>();
  async summaries(shopId: string, limit = HISTORY_LIMIT): Promise<CheckSummary[]> {
    return byNewest((await this.repo.list()).filter((c) => c.shop_id === shopId))
      .slice(0, limit)
      .map(({ report: _report, ...rest }) => rest);
  }
  get(id: string) {
    return this.repo.get(id);
  }
  put(row: CheckRow) {
    return this.repo.put(row);
  }
  remove(id: string) {
    return this.repo.remove(id);
  }
}

export class SupabaseCheckStore implements CheckStore {
  private readonly repo: SupabaseRepository<CheckRow>;
  constructor(private readonly client: AppClient) {
    this.repo = new SupabaseRepository<CheckRow>(client, 'checks');
  }
  async summaries(shopId: string, limit = HISTORY_LIMIT): Promise<CheckSummary[]> {
    const { data, error } = await this.client
      .from('checks')
      .select('id, shop_id, created_at, verdict, placement, subject')
      .eq('shop_id', shopId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(`checks: ${error.message}`);
    return (data ?? []) as CheckSummary[];
  }
  get(id: string) {
    return this.repo.get(id);
  }
  put(row: CheckRow) {
    return this.repo.put(row);
  }
  remove(id: string) {
    return this.repo.remove(id);
  }
}

/** One scan of a Shopify orders export: counts and late orders only, never customer data. */
export interface ScanRow {
  id: string;
  shop_id: string;
  created_at: string;
  updated_at: string;
  /** SHA-256 of the file as dropped: the same file scanned again updates this row instead of adding one. */
  file_sha256: string;
  file_name: string;
  grace_minutes: number;
  orders_total: number;
  flagged: number;
  summary: ScanSummary;
}

export type ScanListItem = Omit<ScanRow, 'summary'>;

export const SCAN_LIST_LIMIT = 20;

export interface ScanStore {
  /** The newest scans of one shop (by last scanned), newest first, without their summaries. */
  list(shopId: string, limit?: number): Promise<ScanListItem[]>;
  get(id: string): Promise<ScanRow | undefined>;
  /** The scan of this exact file, if the shop has one. */
  byFile(shopId: string, sha256: string): Promise<ScanRow | undefined>;
  /** The shop's most recently scanned file other than `exceptId`. */
  latest(shopId: string, exceptId?: string): Promise<ScanRow | undefined>;
  put(row: ScanRow): Promise<ScanRow>;
  remove(id: string): Promise<void>;
}

const withoutIds = ({ id: _id, created_at: _created, ...rest }: ScanRow) => rest;

const LIST_COLUMNS = 'id, shop_id, created_at, updated_at, file_sha256, file_name, grace_minutes, orders_total, flagged';

function byUpdated<T extends { updated_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0));
}

export class MemoryScanStore implements ScanStore {
  private readonly repo = new InMemoryRepository<ScanRow>();
  private async ofShop(shopId: string): Promise<ScanRow[]> {
    return byUpdated((await this.repo.list()).filter((r) => r.shop_id === shopId));
  }
  async list(shopId: string, limit = SCAN_LIST_LIMIT): Promise<ScanListItem[]> {
    return (await this.ofShop(shopId)).slice(0, limit).map(({ summary: _s, ...rest }) => rest);
  }
  get(id: string) {
    return this.repo.get(id);
  }
  async byFile(shopId: string, sha256: string) {
    return (await this.ofShop(shopId)).find((r) => r.file_sha256 === sha256);
  }
  async latest(shopId: string, exceptId?: string) {
    return (await this.ofShop(shopId)).find((r) => r.id !== exceptId);
  }
  put(row: ScanRow) {
    return this.repo.put(row);
  }
  remove(id: string) {
    return this.repo.remove(id);
  }
}

export class SupabaseScanStore implements ScanStore {
  private readonly repo: SupabaseRepository<ScanRow>;
  constructor(private readonly client: AppClient) {
    this.repo = new SupabaseRepository<ScanRow>(client, 'order_scans');
  }
  async list(shopId: string, limit = SCAN_LIST_LIMIT): Promise<ScanListItem[]> {
    const { data, error } = await this.client.from('order_scans').select(LIST_COLUMNS).eq('shop_id', shopId).order('updated_at', { ascending: false }).limit(limit);
    if (error) throw new Error(`order_scans: ${error.message}`);
    return (data ?? []) as ScanListItem[];
  }
  get(id: string) {
    return this.repo.get(id);
  }
  async byFile(shopId: string, sha256: string): Promise<ScanRow | undefined> {
    const { data, error } = await this.client.from('order_scans').select('*').eq('shop_id', shopId).eq('file_sha256', sha256).maybeSingle();
    if (error) throw new Error(`order_scans: ${error.message}`);
    return (data ?? undefined) as ScanRow | undefined;
  }
  async latest(shopId: string, exceptId?: string): Promise<ScanRow | undefined> {
    let q = this.client.from('order_scans').select('*').eq('shop_id', shopId);
    if (exceptId) q = q.neq('id', exceptId);
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(`order_scans: ${error.message}`);
    return (data ?? undefined) as ScanRow | undefined;
  }
  /**
   * Upserts on the file, not the id: two tabs scanning the same file at once
   * still end with one row. id and created_at are left to the database, so a
   * new row gets fresh ones and an existing row keeps its own.
   */
  async put(row: ScanRow): Promise<ScanRow> {
    const { data, error } = await this.client.from('order_scans').upsert(withoutIds(row), { onConflict: 'shop_id,file_sha256' }).select().single();
    if (error) throw new Error(`order_scans: ${error.message}`);
    return data as ScanRow;
  }
  remove(id: string) {
    return this.repo.remove(id);
  }
}

/** A shop's seed Gmail inbox as the page sees it: never the app password, sealed or not. */
export interface SeedInboxRow {
  shop_id: string;
  address: string;
  sender: string;
  subject_hint: string;
  /** True when an app password is kept (sealed by the server) for scheduled checks. */
  has_secret: boolean;
  last_checked_at: string | null;
  last_outcome: string | null;
}

/** Seed inbox rows are written only by the server (/api/seed-check); the page reads them and may forget one. */
export interface SeedStore {
  get(shopId: string): Promise<SeedInboxRow | undefined>;
  remove(shopId: string): Promise<void>;
}

const SEED_COLUMNS = 'shop_id, address, sender, subject_hint, has_secret, last_checked_at, last_outcome';

/** Signed out there is no seed inbox: checks need the server and an account. */
export class MemorySeedStore implements SeedStore {
  readonly rows = new Map<string, SeedInboxRow>();
  async get(shopId: string) {
    return this.rows.get(shopId);
  }
  async remove(shopId: string) {
    this.rows.delete(shopId);
  }
}

export class SupabaseSeedStore implements SeedStore {
  constructor(private readonly client: AppClient) {}
  async get(shopId: string): Promise<SeedInboxRow | undefined> {
    const { data, error } = await this.client.from('seed_inboxes').select(SEED_COLUMNS).eq('shop_id', shopId).maybeSingle();
    if (error) throw new Error(`seed_inboxes: ${error.message}`);
    return (data ?? undefined) as SeedInboxRow | undefined;
  }
  async remove(shopId: string): Promise<void> {
    const { error } = await this.client.from('seed_inboxes').delete().eq('shop_id', shopId);
    if (error) throw new Error(`seed_inboxes: ${error.message}`);
  }
}

/** A shop's Shopify connection as the page sees it: never the client secret, sealed or not. */
export interface ShopConnectionRow {
  shop_id: string;
  shop_domain: string;
  client_id: string;
  /** Granted scopes, comma separated. */
  scopes: string;
  shop_name: string;
  /** The seed address canaries go to, fixed when the shop was connected ('' when none was set up then). */
  canary_email: string;
  updated_at: string;
}

/** Connections are written only by the server (/api/shopify/connect); the page reads them and may disconnect. */
export interface ConnectionStore {
  get(shopId: string): Promise<ShopConnectionRow | undefined>;
  remove(shopId: string): Promise<void>;
}

const CONNECTION_COLUMNS = 'shop_id, shop_domain, client_id, scopes, shop_name, canary_email, updated_at';

export class MemoryConnectionStore implements ConnectionStore {
  readonly rows = new Map<string, ShopConnectionRow>();
  async get(shopId: string) {
    return this.rows.get(shopId);
  }
  async remove(shopId: string) {
    this.rows.delete(shopId);
  }
}

export class SupabaseConnectionStore implements ConnectionStore {
  constructor(private readonly client: AppClient) {}
  async get(shopId: string): Promise<ShopConnectionRow | undefined> {
    const { data, error } = await this.client.from('shop_connections').select(CONNECTION_COLUMNS).eq('shop_id', shopId).maybeSingle();
    if (error) throw new Error(`shop_connections: ${error.message}`);
    return (data ?? undefined) as ShopConnectionRow | undefined;
  }
  async remove(shopId: string): Promise<void> {
    const { error } = await this.client.from('shop_connections').delete().eq('shop_id', shopId);
    if (error) throw new Error(`shop_connections: ${error.message}`);
  }
}

export type CanaryStatus = 'placing' | 'placed' | 'failed' | 'unknown' | 'arrived' | 'no-email';

/** One canary order placed in the shop for the seed inbox, and what became of its email. */
export interface CanaryRow {
  id: string;
  shop_id: string;
  created_at: string;
  variant_id: string;
  variant_title: string;
  status: CanaryStatus;
  order_name: string;
  placed_at: string | null;
  arrived_at: string | null;
  transit_seconds: number | null;
  placement: Placement | null;
  seed_where: SeedWhere | null;
  check_id: string | null;
  error: string;
  /** 'schedule' when the scheduled run placed it (milestone 5); absent in rows made before. */
  source?: 'page' | 'schedule';
}

/** The fields the page may change after the server placed the order. */
export type CanaryUpdate = Partial<Pick<CanaryRow, 'status' | 'arrived_at' | 'transit_seconds' | 'placement' | 'seed_where' | 'check_id' | 'error'>>;

export const CANARY_LIST_LIMIT = 20;

/** Canary rows are inserted by the server (/api/shopify/canary); the page lists them and records the email's arrival. */
export interface CanaryStore {
  list(shopId: string, limit?: number): Promise<CanaryRow[]>;
  update(id: string, patch: CanaryUpdate): Promise<void>;
}

const CANARY_COLUMNS = 'id, shop_id, created_at, variant_id, variant_title, status, order_name, placed_at, arrived_at, transit_seconds, placement, seed_where, check_id, error, source';

export class MemoryCanaryStore implements CanaryStore {
  readonly rows: CanaryRow[] = [];
  async list(shopId: string, limit = CANARY_LIST_LIMIT) {
    return byNewest(this.rows.filter((r) => r.shop_id === shopId)).slice(0, limit);
  }
  async update(id: string, patch: CanaryUpdate) {
    const r = this.rows.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
  }
  /** Signed out, the sample canary is added here. */
  add(row: CanaryRow) {
    this.rows.push(row);
  }
}

export class SupabaseCanaryStore implements CanaryStore {
  constructor(private readonly client: AppClient) {}
  async list(shopId: string, limit = CANARY_LIST_LIMIT): Promise<CanaryRow[]> {
    const { data, error } = await this.client.from('canary_orders').select(CANARY_COLUMNS).eq('shop_id', shopId).order('created_at', { ascending: false }).limit(limit);
    if (error) throw new Error(`canary_orders: ${error.message}`);
    return (data ?? []) as CanaryRow[];
  }
  async update(id: string, patch: CanaryUpdate): Promise<void> {
    const { error } = await this.client.from('canary_orders').update(patch).eq('id', id);
    if (error) throw new Error(`canary_orders: ${error.message}`);
  }
}

/** A shop's scheduled canary (milestone 5): written only by the server (/api/schedule), read here. Weekday and hour are UTC. */
export interface ScheduleRow {
  shop_id: string;
  enabled: boolean;
  cadence: 'daily' | 'weekly';
  weekday: number;
  hour: number;
  variant_id: string | null;
  variant_title: string;
  alerts: boolean;
  digest: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_outcome: string;
  last_digest_at: string | null;
  updated_at: string;
}

export interface ScheduleStore {
  get(shopId: string): Promise<ScheduleRow | undefined>;
  /** Deletes the shop's schedule (when the shop is disconnected). */
  remove(shopId: string): Promise<void>;
}

const SCHEDULE_COLUMNS = 'shop_id, enabled, cadence, weekday, hour, variant_id, variant_title, alerts, digest, next_run_at, last_run_at, last_outcome, last_digest_at, updated_at';

export class MemoryScheduleStore implements ScheduleStore {
  readonly rows = new Map<string, ScheduleRow>();
  async get(shopId: string) {
    return this.rows.get(shopId);
  }
  async remove(shopId: string) {
    this.rows.delete(shopId);
  }
}

export class SupabaseScheduleStore implements ScheduleStore {
  constructor(private readonly client: AppClient) {}
  async get(shopId: string): Promise<ScheduleRow | undefined> {
    const { data, error } = await this.client.from('canary_schedules').select(SCHEDULE_COLUMNS).eq('shop_id', shopId).maybeSingle();
    if (error) throw new Error(`canary_schedules: ${error.message}`);
    return (data ?? undefined) as ScheduleRow | undefined;
  }
  async remove(shopId: string): Promise<void> {
    const { error } = await this.client.from('canary_schedules').delete().eq('shop_id', shopId);
    if (error) throw new Error(`canary_schedules: ${error.message}`);
  }
}

export interface Stores {
  shops: Repository<ShopRow>;
  checks: CheckStore;
  scans: ScanStore;
  seeds: SeedStore;
  connections: ConnectionStore;
  canaries: CanaryStore;
  schedules: ScheduleStore;
  /** True when rows reach the account (signed in). */
  saved: boolean;
  /**
   * For calls to our own functions: the token of the person these stores are for, or a refusal (SessionMoved) when the
   * session is not theirs. Absent signed out. A flow takes the stores once, when it starts, and uses them to its end:
   * that is how it keeps the person it started for.
   */
  token?: () => Promise<string>;
}

export function memoryStores(): Stores {
  return { shops: new InMemoryRepository<ShopRow>(), checks: new MemoryCheckStore(), scans: new MemoryScanStore(), seeds: new MemorySeedStore(), connections: new MemoryConnectionStore(), canaries: new MemoryCanaryStore(), schedules: new MemoryScheduleStore(), saved: false };
}

export function supabaseStores(client: AppClient): Stores {
  return { shops: new SupabaseRepository<ShopRow>(client, 'shops'), checks: new SupabaseCheckStore(client), scans: new SupabaseScanStore(client), seeds: new SupabaseSeedStore(client), connections: new SupabaseConnectionStore(client), canaries: new SupabaseCanaryStore(client), schedules: new SupabaseScheduleStore(client), saved: true };
}

/** Newest first. */
export function byNewest<T extends { created_at: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}
