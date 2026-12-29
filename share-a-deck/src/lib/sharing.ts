/**
 * What anyone with a link may do (section 5: `shared_deck`, `report_deck`, `count_play`, granted to `anon`) and what an
 * admin does (`admin_*`, each refusing a non-admin with `not_admin`), behind two small interfaces, each with the live
 * site's implementation over the schema's functions and an in-memory one over MemoryWorld for the tests and the build
 * without Supabase env. Every text from another person comes back through `drawable` (TR-sad-1), and the page puts it
 * in as text (AC-74).
 */
import { CATEGORIES, checkDeck, drawable, plainText, wordsOf, type CardIn, type Category } from '../core/kidsafe';
import { LIMITS } from '../core/limits';
import { FIXTURE_DECKS, FIXTURE_HIDDEN, FIXTURE_OWNER, FIXTURE_REPORTERS, FIXTURE_SHARED } from '../core/fixtures';
import { tokenOrRefuse, withToken } from './tokens';
import { cardsOf, sharedFrom, type HiddenReason, type MemoryDeck, type MemoryWorld, type RpcClient, type SharedView, sharedOf } from './repository';

// ---- Anyone with a link ------------------------------------------------------------------------------------------

/** `report_deck`'s answers the page words (AC-66). */
export type ReportAnswer = 'sent' | 'already_reported' | 'under_review' | 'not_found';
export const REPORT_REASONS = ['unsafe', 'personal_info', 'spam', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface PublicDecks {
  /** `shared_deck(code)`: what a link shows. */
  shared(code: string): Promise<SharedView>;
  /** `report_deck(code, reporter, reason, note)`: the reporter is the device's random id, and nothing else is sent. */
  report(code: string, reporter: string, reason: ReportReason, note: string | null): Promise<ReportAnswer>;
  /** `count_play(code)`: one more round of a shared deck (AC-69). */
  countPlay(code: string): Promise<void>;
}

/** The live site's link calls, on a client that carries no person (the anon key only: AC-64, AC-66). */
export class SupabasePublicDecks implements PublicDecks {
  constructor(private readonly client: RpcClient) {}

  async shared(code: string): Promise<SharedView> {
    const { data, error } = await this.client.rpc('shared_deck', { code });
    if (error) throw new Error(error.message);
    return sharedFrom(data);
  }

  async report(code: string, reporter: string, reason: ReportReason, note: string | null): Promise<ReportAnswer> {
    const { data, error } = await this.client.rpc('report_deck', { code, reporter, reason, note });
    if (error) throw new Error(error.message);
    return reportAnswer(data);
  }

  async countPlay(code: string): Promise<void> {
    const { error } = await this.client.rpc('count_play', { code });
    if (error) throw new Error(error.message);
  }
}

/** `report_deck`'s jsonb as an answer; `bad_request` and anything unreadable are errors. */
export function reportAnswer(v: unknown): ReportAnswer {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  if (o.ok === true) return 'sent';
  if (o.code === 'already_reported' || o.code === 'under_review' || o.code === 'not_found') return o.code;
  throw new Error(`report_deck: ${typeof o.code === 'string' ? o.code : 'no answer'}`);
}

const CODE = new RegExp(`^[${LIMITS.shareCodeAlphabet}]{${LIMITS.shareCodeLength}}$`);
const REPORTER = /^[0-9a-fA-F]{16,64}$/;

/** The in-memory link calls, with the rules of 0001's three functions. */
export class InMemoryPublicDecks implements PublicDecks {
  constructor(private readonly world: MemoryWorld) {}

  async shared(code: string): Promise<SharedView> {
    this.world.calls.push('anon shared_deck');
    await this.world.hold?.('shared_deck');
    return sharedOf(this.world, code);
  }

  async report(code: string, reporter: string, reason: ReportReason, note: string | null): Promise<ReportAnswer> {
    this.world.calls.push('anon report_deck');
    await this.world.hold?.('report_deck');
    if (!REPORTER.test(reporter) || !(REPORT_REASONS as readonly string[]).includes(reason) || (note !== null && Array.from(note).length > LIMITS.reportNote)) throw new Error('report_deck: bad_request');
    const d = CODE.test(code) ? this.world.byCode(code) : undefined;
    if (!d) return 'not_found';
    if (d.status === 'hidden') return 'under_review';
    const h = `${reporter.toLowerCase()}:${d.id}`;
    if (this.world.reports.some((r) => r.deckId === d.id && r.reporter === h)) return 'already_reported';
    const trimmed = note?.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') ?? '';
    this.world.reports.push({ deckId: d.id, reporter: h, reason, note: trimmed || null, createdAt: this.world.stamp(), dismissedAt: null });
    if (this.world.reports.filter((r) => r.deckId === d.id && !r.dismissedAt).length >= LIMITS.hideAfterReporters) {
      d.status = 'hidden';
      d.hiddenReason = 'reports';
    }
    return 'sent';
  }

  async countPlay(code: string): Promise<void> {
    this.world.calls.push('anon count_play');
    const d = this.world.byCode(code);
    if (!d || d.status !== 'ok') return;
    d.plays += 1;
    d.lastPlayedAt = this.world.stamp();
  }
}

// ---- The admin ---------------------------------------------------------------------------------------------------

/** A person who signed in to the app, as `admin_users()` lists them (AC-72). */
export interface AdminPerson {
  userId: string;
  email: string;
  name: string;
  firstSeen: string;
  lastSeen: string;
  decks: number;
  shared: number;
  sharingBlocked: boolean;
}

/** `admin_stats()` (AC-72). */
export interface AdminStats {
  people: number;
  new7d: number;
  decks: number;
  shared: number;
  plays: number;
  openReports: number;
}

/** A row of `admin_reports()`: a deck with open reports, or hidden (S3-1). */
export interface AdminReportRow {
  deckId: string;
  title: string;
  cards: number;
  status: 'ok' | 'hidden';
  hiddenReason: HiddenReason | null;
  openReports: number;
  reasons: string[];
  lastReport: string | null;
  ownerId: string;
  ownerEmail: string;
  ownerBlocked: boolean;
}

/** `admin_deck(id)`: the deck and each open report (AC-73). */
export interface AdminDeckView {
  id: string;
  title: string;
  topic: string;
  cards: CardIn[];
  status: 'ok' | 'hidden';
  hiddenReason: HiddenReason | null;
  shared: boolean;
  plays: number;
  ownerId: string;
  reports: { reason: string; note: string | null; createdAt: string }[];
}

/** An admin function's refusal: `not_admin`, `not_found`, `bad_term`, `bad_category`. */
export class AdminRefusal extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'AdminRefusal';
  }
}

export interface AdminApi {
  users(): Promise<AdminPerson[]>;
  stats(): Promise<AdminStats>;
  reports(): Promise<AdminReportRow[]>;
  deck(id: string): Promise<AdminDeckView>;
  hide(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  dismiss(id: string): Promise<number>;
  /** `admin_block_sharing`: how many decks it unshared. */
  block(userId: string): Promise<number>;
  unblock(userId: string): Promise<void>;
  /** `admin_add_blocked_term`: the term as the check reads it, and how many shared decks it hid. */
  addTerm(term: string, category: Category): Promise<{ term: string; hidden: number }>;
  removeTerm(term: string): Promise<{ term: string; removed: boolean }>;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);
const reasonOf = (v: unknown): HiddenReason | null => (v === 'reports' || v === 'admin' || v === 'term' ? v : null);
const statusOf = (v: unknown): 'ok' | 'hidden' => (v === 'hidden' ? 'hidden' : 'ok');

export function adminPersonOf(r: Record<string, unknown>): AdminPerson {
  return {
    userId: str(r.user_id),
    email: drawable(str(r.email)),
    name: drawable(str(r.display_name)),
    firstSeen: str(r.first_seen),
    lastSeen: str(r.last_seen),
    decks: num(r.decks),
    shared: num(r.shared),
    sharingBlocked: typeof r.share_blocked_at === 'string',
  };
}

export function adminReportOf(r: Record<string, unknown>): AdminReportRow {
  const status = statusOf(r.status);
  return {
    deckId: str(r.deck_id),
    title: drawable(str(r.title)),
    cards: num(r.cards),
    status,
    hiddenReason: status === 'hidden' ? (reasonOf(r.hidden_reason) ?? 'admin') : null,
    openReports: num(r.open_reports),
    reasons: Array.isArray(r.reasons) ? r.reasons.filter((x): x is string => typeof x === 'string') : [],
    lastReport: typeof r.last_report === 'string' ? r.last_report : null,
    ownerId: str(r.owner_id),
    ownerEmail: drawable(str(r.owner_email)),
    ownerBlocked: r.owner_sharing_blocked === true,
  };
}

export function adminDeckOf(o: Record<string, unknown>): AdminDeckView {
  const d = (o.deck && typeof o.deck === 'object' ? o.deck : {}) as Record<string, unknown>;
  const status = statusOf(d.status);
  const reports = Array.isArray(o.reports) ? (o.reports as unknown[]) : [];
  return {
    id: str(d.id),
    title: drawable(str(d.title)),
    topic: drawable(str(d.topic)),
    cards: cardsOf(d.cards),
    status,
    hiddenReason: status === 'hidden' ? (reasonOf(d.hidden_reason) ?? 'admin') : null,
    shared: d.shared === true,
    plays: num(d.plays),
    ownerId: str(d.owner_id),
    reports: reports
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => ({ reason: str(r.reason), note: typeof r.note === 'string' ? drawable(r.note) : null, createdAt: str(r.created_at) })),
  };
}

/** The live site's admin calls, with the signed-in person's session; the database decides who is an admin. */
export class SupabaseAdmin implements AdminApi {
  /** `token`: the person's token for each call (RTT-1, D-169); without it the client's own session goes. */
  constructor(
    private readonly client: RpcClient,
    private readonly token?: () => Promise<string | null>,
  ) {}

  private async call(fn: string, args?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.rpc(fn, args), t);
    if (error) throw new Error(error.message);
    const o = (data && typeof data === 'object' ? data : null) as Record<string, unknown> | null;
    if (!o) throw new Error(`${fn}: no answer`);
    if (o.ok === false) throw new AdminRefusal(str(o.code) || 'failed');
    return o;
  }

  async users(): Promise<AdminPerson[]> {
    const o = await this.call('admin_users');
    return (Array.isArray(o.users) ? (o.users as Record<string, unknown>[]) : []).map(adminPersonOf);
  }

  async stats(): Promise<AdminStats> {
    const o = await this.call('admin_stats');
    return { people: num(o.people), new7d: num(o.new_7d), decks: num(o.decks), shared: num(o.shared), plays: num(o.plays), openReports: num(o.open_reports) };
  }

  async reports(): Promise<AdminReportRow[]> {
    const o = await this.call('admin_reports');
    return (Array.isArray(o.decks) ? (o.decks as Record<string, unknown>[]) : []).map(adminReportOf);
  }

  async deck(id: string): Promise<AdminDeckView> {
    return adminDeckOf(await this.call('admin_deck', { deck_id: id }));
  }

  async hide(id: string): Promise<void> {
    await this.call('admin_hide_deck', { deck_id: id });
  }

  async restore(id: string): Promise<void> {
    await this.call('admin_restore_deck', { deck_id: id });
  }

  async remove(id: string): Promise<void> {
    await this.call('admin_delete_deck', { deck_id: id });
  }

  async dismiss(id: string): Promise<number> {
    return num((await this.call('admin_dismiss_reports', { deck_id: id })).dismissed);
  }

  async block(userId: string): Promise<number> {
    return num((await this.call('admin_block_sharing', { user_id: userId })).unshared);
  }

  async unblock(userId: string): Promise<void> {
    await this.call('admin_unblock_sharing', { user_id: userId });
  }

  async addTerm(term: string, category: Category): Promise<{ term: string; hidden: number }> {
    const o = await this.call('admin_add_blocked_term', { term, category });
    return { term: str(o.term), hidden: num(o.hidden) };
  }

  async removeTerm(term: string): Promise<{ term: string; removed: boolean }> {
    const o = await this.call('admin_remove_blocked_term', { term });
    return { term: str(o.term), removed: o.removed === true };
  }
}

/** The in-memory admin calls of `person`, with the rules of 0001's admin functions. */
export class InMemoryAdmin implements AdminApi {
  constructor(
    private readonly world: MemoryWorld,
    readonly person: string,
  ) {}

  private async gate(fn: string): Promise<void> {
    this.world.calls.push(`${this.person} ${fn}`);
    await this.world.hold?.(fn);
    if (!this.world.admins.has(this.person)) throw new AdminRefusal('not_admin');
  }

  private deckOr(id: string): MemoryDeck {
    const d = this.world.decks.get(id);
    if (!d) throw new AdminRefusal('not_found');
    return d;
  }

  private open(id: string) {
    return this.world.reports.filter((r) => r.deckId === id && !r.dismissedAt);
  }

  async users(): Promise<AdminPerson[]> {
    await this.gate('admin_users');
    const decks = [...this.world.decks.values()];
    return [...this.world.people.entries()]
      .sort(([ia, a], [ib, b]) => (a.firstSeen === b.firstSeen ? (ia < ib ? -1 : 1) : a.firstSeen < b.firstSeen ? 1 : -1))
      .slice(0, LIMITS.adminUsers)
      .map(([id, p]) => ({
        userId: id,
        email: drawable(p.email ?? `${id.slice(-4)}@example.com`),
        name: drawable(p.name ?? ''),
        firstSeen: p.firstSeen,
        lastSeen: p.lastSeen ?? p.firstSeen,
        decks: decks.filter((d) => d.owner === id).length,
        shared: decks.filter((d) => d.owner === id && d.shareCode).length,
        sharingBlocked: !!p.shareBlockedAt,
      }));
  }

  async stats(): Promise<AdminStats> {
    await this.gate('admin_stats');
    const decks = [...this.world.decks.values()];
    const weekAgo = new Date(Date.parse(this.world.stamp()) - 7 * 24 * 3600 * 1000).toISOString();
    return {
      people: this.world.people.size,
      new7d: [...this.world.people.values()].filter((p) => p.firstSeen > weekAgo).length,
      decks: decks.length,
      shared: decks.filter((d) => d.shareCode).length,
      plays: decks.reduce((n, d) => n + d.plays, 0),
      openReports: this.world.reports.filter((r) => !r.dismissedAt).length,
    };
  }

  async reports(): Promise<AdminReportRow[]> {
    await this.gate('admin_reports');
    return [...this.world.decks.values()]
      .filter((d) => d.status === 'hidden' || this.open(d.id).length > 0)
      .map((d) => {
        const open = this.open(d.id);
        const p = this.world.people.get(d.owner);
        return {
          deckId: d.id,
          title: drawable(d.title),
          cards: d.cards.length,
          status: d.status,
          hiddenReason: d.hiddenReason,
          openReports: open.length,
          reasons: [...new Set(open.map((r) => r.reason))].sort(),
          lastReport: open.length ? open[open.length - 1].createdAt : null,
          ownerId: d.owner,
          ownerEmail: drawable(p?.email ?? `${d.owner.slice(-4)}@example.com`),
          ownerBlocked: !!p?.shareBlockedAt,
        };
      })
      .sort((a, b) => b.openReports - a.openReports || (b.lastReport ?? '').localeCompare(a.lastReport ?? ''));
  }

  async deck(id: string): Promise<AdminDeckView> {
    await this.gate('admin_deck');
    const d = this.deckOr(id);
    return {
      id: d.id,
      title: drawable(d.title),
      topic: drawable(d.topic),
      cards: cardsOf(d.cards),
      status: d.status,
      hiddenReason: d.hiddenReason,
      shared: d.shareCode !== null,
      plays: d.plays,
      ownerId: d.owner,
      reports: this.open(id).map((r) => ({ reason: r.reason, note: r.note === null ? null : drawable(r.note), createdAt: r.createdAt })),
    };
  }

  async hide(id: string): Promise<void> {
    await this.gate('admin_hide_deck');
    Object.assign(this.deckOr(id), { status: 'hidden', hiddenReason: 'admin' });
  }

  async restore(id: string): Promise<void> {
    await this.gate('admin_restore_deck');
    Object.assign(this.deckOr(id), { status: 'ok', hiddenReason: null });
    this.dismissOpen(id);
  }

  async remove(id: string): Promise<void> {
    await this.gate('admin_delete_deck');
    this.deckOr(id);
    this.world.dropDeck(id);
  }

  private dismissOpen(id: string): number {
    const open = this.open(id);
    const at = this.world.stamp();
    for (const r of open) Object.assign(r, { dismissedAt: at, note: null });
    return open.length;
  }

  async dismiss(id: string): Promise<number> {
    await this.gate('admin_dismiss_reports');
    return this.dismissOpen(id);
  }

  async block(userId: string): Promise<number> {
    await this.gate('admin_block_sharing');
    const p = this.world.people.get(userId);
    if (!p) throw new AdminRefusal('not_found');
    p.shareBlockedAt ??= this.world.stamp();
    let n = 0;
    for (const d of this.world.decks.values()) {
      if (d.owner === userId && d.shareCode) {
        d.shareCode = null;
        d.sharedAt = null;
        n++;
      }
    }
    return n;
  }

  async unblock(userId: string): Promise<void> {
    await this.gate('admin_unblock_sharing');
    const p = this.world.people.get(userId);
    if (!p) throw new AdminRefusal('not_found');
    p.shareBlockedAt = null;
  }

  async addTerm(term: string, category: Category): Promise<{ term: string; hidden: number }> {
    await this.gate('admin_add_blocked_term');
    const t = wordsOf(plainText(term));
    if (Array.from(t).length > 80 || t.replace(/ /g, '').length < 2) throw new AdminRefusal('bad_term');
    if (!CATEGORIES.includes(category)) throw new AdminRefusal('bad_category');
    if (!this.world.allTerms().some((x) => x.term === t)) this.world.terms.push({ term: t, category });
    let hidden = 0;
    for (const d of this.world.decks.values()) {
      if (!d.shareCode || d.status !== 'ok') continue;
      if (checkDeck(d.title, d.topic, d.cards, this.world.allTerms()).flags.some((f) => f.category !== 'link')) {
        Object.assign(d, { status: 'hidden', hiddenReason: 'term' });
        hidden++;
      }
    }
    return { term: t, hidden };
  }

  async removeTerm(term: string): Promise<{ term: string; removed: boolean }> {
    await this.gate('admin_remove_blocked_term');
    const t = wordsOf(plainText(term));
    const i = this.world.terms.findIndex((x) => x.term === t);
    if (i >= 0) this.world.terms.splice(i, 1);
    return { term: t, removed: i >= 0 };
  }
}

// ---- The fixture decks (section 4) -------------------------------------------------------------------------------

export { FIXTURE_DECKS, FIXTURE_HIDDEN, FIXTURE_OWNER, FIXTURE_REPORTERS, FIXTURE_SHARED };

/**
 * Seeds `world` with the two fixture decks of section 4, owned by `owner` (an adult): the shared one, and the other
 * shared and then hidden by three reports through `report_deck`'s own rule. The build without Supabase env does this on
 * every load; a build with env has no fixtures.
 */
export function seedFixtures(world: MemoryWorld, owner = FIXTURE_OWNER): void {
  if (!world.people.has(owner)) world.addPerson(owner, true);
  for (const f of FIXTURE_DECKS) {
    if (world.byCode(f.code)) continue;
    const at = world.stamp();
    const id = `00000000-0000-4000-8000-${f.code === FIXTURE_SHARED ? '0000000000e1' : '0000000000e2'}`;
    world.decks.set(id, {
      id,
      owner,
      title: f.title,
      topic: f.topic,
      cards: f.cards.map((c) => ({ ...c })),
      source: 'typed',
      status: 'ok',
      hiddenReason: null,
      shareCode: f.code,
      sharedAt: at,
      plays: 0,
      lastPlayedAt: null,
      createdAt: at,
      updatedAt: at,
    });
  }
  const hidden = world.byCode(FIXTURE_HIDDEN)!;
  if (hidden.status === 'hidden') return;
  for (const r of FIXTURE_REPORTERS) world.reports.push({ deckId: hidden.id, reporter: `${r}:${hidden.id}`, reason: 'unsafe', note: null, createdAt: world.stamp(), dismissedAt: null });
  Object.assign(hidden, { status: 'hidden', hiddenReason: 'reports' });
}
