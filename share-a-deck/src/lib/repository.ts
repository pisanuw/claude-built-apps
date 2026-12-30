/**
 * Data access behind a small interface (docs/platform.md, section 5), so the
 * UI and the tests never depend on the network: InMemoryRepository for
 * vitest, `vite preview` and the Playwright walkthrough; SupabaseRepository
 * over one table of the app's schema for the live site.
 */
import { tokenOrRefuse, withToken } from './tokens';
import { SOURCES, type Source } from '../core/deck';
import { checkDeck, drawable, listTerms, type CardIn, type Flag, type FlagCategory, type Term } from '../core/kidsafe';
import { DECK_LIMIT_SENTENCE, LIMITS } from '../core/limits';
import type { AppClient } from './supabase';

export interface Entity {
  id: string;
}

export interface Repository<T extends Entity> {
  list(): Promise<T[]>;
  get(id: string): Promise<T | undefined>;
  /** Inserts or replaces the item with that id. */
  put(item: T): Promise<T>;
  remove(id: string): Promise<void>;
}

/** A new id for an entity created in the browser. */
export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Keeps copies, so callers cannot change stored items by reference. */
export class InMemoryRepository<T extends Entity> implements Repository<T> {
  private readonly items = new Map<string, T>();

  constructor(seed: T[] = []) {
    for (const item of seed) this.items.set(item.id, structuredClone(item));
  }

  async list(): Promise<T[]> {
    return [...this.items.values()].map((i) => structuredClone(i));
  }

  async get(id: string): Promise<T | undefined> {
    const item = this.items.get(id);
    return item ? structuredClone(item) : undefined;
  }

  async put(item: T): Promise<T> {
    this.items.set(item.id, structuredClone(item));
    return structuredClone(item);
  }

  async remove(id: string): Promise<void> {
    this.items.delete(id);
  }
}

/**
 * One table in the app's schema (the client is created with
 * `db: { schema: 'app_share_a_deck' }`). The database fills `user_id` from its
 * `default auth.uid()`, and row level security keeps every call to the
 * signed-in user's rows, so this class never sends or filters by user.
 */
export class SupabaseRepository<T extends Entity> implements Repository<T> {
  constructor(
    private readonly client: AppClient,
    private readonly table: string,
    private readonly orderBy: string = 'created_at',
  ) {}

  async list(): Promise<T[]> {
    const { data, error } = await this.client.from(this.table).select('*').order(this.orderBy, { ascending: true });
    if (error) throw new Error(`${this.table}: ${error.message}`);
    return (data ?? []) as T[];
  }

  async get(id: string): Promise<T | undefined> {
    const { data, error } = await this.client.from(this.table).select('*').eq('id', id).maybeSingle();
    if (error) throw new Error(`${this.table}: ${error.message}`);
    return (data ?? undefined) as T | undefined;
  }

  async put(item: T): Promise<T> {
    const { data, error } = await this.client.from(this.table).upsert(item).select().single();
    if (error) throw new Error(`${this.table}: ${error.message}`);
    return data as T;
  }

  async remove(id: string): Promise<void> {
    const { error } = await this.client.from(this.table).delete().eq('id', id);
    if (error) throw new Error(`${this.table}: ${error.message}`);
  }
}

/** What the page stores for a signed-in person; milestone 1 has the visit, milestone 5 adds the decks. */
export interface PersonStore {
  /** app_share_a_deck.touch_person(): "this person used the app", at most once an hour on the server's side. */
  touchPerson(): Promise<void>;
}

/** The part of the Supabase client a PersonStore calls (its `db.schema` is the app's schema). */
export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** The live site's store: the schema's functions, called with the signed-in person's session. */
export class SupabasePersonStore implements PersonStore {
  /** `token`: the person's token for each request (RTT-1, D-169); without it the client's own session goes. */
  constructor(
    private readonly client: RpcClient,
    private readonly token?: () => Promise<string | null>,
  ) {}

  async touchPerson(): Promise<void> {
    const t = await tokenOrRefuse(this.token);
    const { error } = await withToken(this.client.rpc('touch_person'), t);
    if (error) throw new Error(error.message);
  }
}

// ---- Saved decks (milestone 5: AC-58 to AC-62, AC-70) ------------------------------------------------------------

/** Why a deck is hidden (section 5, `decks.hidden_reason`). */
export type HiddenReason = 'reports' | 'admin' | 'term';

/** A saved deck as the page holds it: the owner's view of a `decks` row, every text through `drawable` (TR-sad-1). */
export interface SavedDeck {
  id: string;
  title: string;
  /** The topic note; '' for none. */
  topic: string;
  cards: CardIn[];
  source: Source;
  status: 'ok' | 'hidden';
  hiddenReason: HiddenReason | null;
  shareCode: string | null;
  sharedAt: string | null;
  plays: number;
  lastPlayedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the owner writes: the four columns `decks_guard` lets an owner set. */
export interface DeckInput {
  title: string;
  topic: string;
  cards: CardIn[];
  source: Source;
}

/** What anyone with a link reads (`shared_deck`, AC-13). */
export type SharedView = { status: 'ok'; title: string; topic: string; cards: CardIn[]; plays: number } | { status: 'hidden' } | { status: 'not_found' };

/** The codes the database refuses with, and `failed` for an answer the page cannot read. */
export type RefusalCode =
  | 'not_signed_in'
  | 'adult_not_confirmed'
  | 'deck_limit'
  | 'not_kid_safe'
  | 'bad_card'
  | 'bad_deck'
  | 'no_such_deck'
  | 'sharing_blocked'
  | 'deck_hidden'
  | 'too_few_cards'
  | 'not_found'
  | 'failed';

/**
 * A refusal from the database (or the in-memory repository that stands for it), with the fields that failed for
 * `not_kid_safe` and `bad_card` (S3-2: the trigger and `share_deck` both carry them) and, for the 51st deck, the
 * database's own sentence as `message` (AC-59: "shown as it is").
 */
export class DeckRefusal extends Error {
  constructor(
    readonly code: RefusalCode,
    message: string = code,
    readonly fields: Flag[] = [],
  ) {
    super(message);
    this.name = 'DeckRefusal';
  }
}

/**
 * The signed-in person's decks and data, through the schema's table and functions (section 5). One interface for the
 * live site (SupabaseDeckRepository) and for the tests and `vite preview` (InMemoryDeckRepository), so the page and
 * test/deck-repository.test.ts run the same calls against both (AC-59). Refusals throw DeckRefusal; anything else
 * (the network, a reply the page cannot read) throws a plain Error, which the page shows as "failed" in words.
 */
export interface DeckRepository {
  /** Has this person confirmed they are an adult (`people.adult_confirmed_at`)? */
  adultConfirmed(): Promise<boolean>;
  /** `confirm_adult()`: kept once, the first time. */
  confirmAdult(): Promise<void>;
  /** The person's decks, newest-changed first. */
  list(): Promise<SavedDeck[]>;
  get(id: string): Promise<SavedDeck | undefined>;
  create(d: DeckInput): Promise<SavedDeck>;
  /** An owner's edit: an update, never an upsert (an upsert at 50 decks would be refused by the insert's count). */
  update(id: string, d: DeckInput): Promise<SavedDeck>;
  remove(id: string): Promise<void>;
  /** `share_deck`: the deck's share code. */
  share(id: string): Promise<string>;
  unshare(id: string): Promise<void>;
  /** `shared_deck(code)`: what a link shows. */
  shared(code: string): Promise<SharedView>;
  /** `copy_shared_deck(code)`: "Make my own copy" (AC-68); the new deck's id. */
  copyShared(code: string): Promise<string>;
  /** `export_my_data()`: the person's row and every deck, as one object. */
  exportData(): Promise<Record<string, unknown>>;
  /** `delete_my_data()`: how many decks were deleted. */
  deleteAll(): Promise<number>;
}

const HIDDEN_REASONS: readonly HiddenReason[] = ['reports', 'admin', 'term'];
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' ? v : null);

/** A deck's cards as the page keeps them: only `{ t, h? }` with text, every text through `drawable` (TR-sad-1). */
export function cardsOf(v: unknown): CardIn[] {
  if (!Array.isArray(v)) return [];
  const out: CardIn[] = [];
  for (const c of v) {
    if (!c || typeof c !== 'object') continue;
    const t = drawable(str((c as { t?: unknown }).t)).trim();
    if (!t) continue;
    const h = drawable(str((c as { h?: unknown }).h)).trim();
    out.push(h ? { t, h } : { t });
  }
  return out;
}

/** A `decks` row (snake case, as the Data API answers) as a SavedDeck. */
export function deckFromRow(r: Record<string, unknown>): SavedDeck {
  const source = SOURCES.includes(r.source as Source) ? (r.source as Source) : 'typed';
  const reason = HIDDEN_REASONS.includes(r.hidden_reason as HiddenReason) ? (r.hidden_reason as HiddenReason) : null;
  return {
    id: str(r.id),
    title: drawable(str(r.title)),
    topic: drawable(str(r.topic)),
    cards: cardsOf(r.cards),
    source,
    status: r.status === 'hidden' ? 'hidden' : 'ok',
    hiddenReason: r.status === 'hidden' ? (reason ?? 'admin') : null,
    shareCode: strOrNull(r.share_code),
    sharedAt: strOrNull(r.shared_at),
    plays: typeof r.plays === 'number' ? r.plays : 0,
    lastPlayedAt: strOrNull(r.last_played_at),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

/** `shared_deck`'s answer as the page reads it; anything else is `not_found`. */
export function sharedFrom(v: unknown): SharedView {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  if (o.status === 'hidden') return { status: 'hidden' };
  if (o.status !== 'ok') return { status: 'not_found' };
  return { status: 'ok', title: drawable(str(o.title)), topic: drawable(str(o.topic)), cards: cardsOf(o.cards), plays: typeof o.plays === 'number' ? o.plays : 0 };
}

/** The `fields` of a `not_kid_safe` or `bad_card` answer (a JSON array, or its text in an error's detail). */
export function flagsOf(v: unknown): Flag[] {
  let a = v;
  if (typeof v === 'string') {
    try {
      a = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(a)) return [];
  return a
    .filter((f): f is { field: string; category: FlagCategory } => !!f && typeof f === 'object' && typeof (f as Flag).field === 'string' && typeof (f as Flag).category === 'string')
    .map((f) => ({ field: f.field, category: f.category }));
}

const KNOWN: readonly RefusalCode[] = ['not_signed_in', 'adult_not_confirmed', 'not_kid_safe', 'bad_card', 'bad_deck', 'no_such_deck', 'sharing_blocked', 'deck_hidden', 'too_few_cards', 'not_found'];

/** A Data API error (PostgREST's `{ message, details, hint, code }`) as a refusal, or a plain Error. */
export function refusalOf(e: { message?: string; details?: string | null; hint?: string | null } | null | undefined): Error {
  const message = e?.message ?? '';
  if (e?.hint === 'deck_limit') return new DeckRefusal('deck_limit', message || DECK_LIMIT_SENTENCE);
  if ((KNOWN as readonly string[]).includes(message)) return new DeckRefusal(message as RefusalCode, message, flagsOf(e?.details));
  return new Error(message || 'The database did not answer.');
}

/** A function's `{ ok: false, code, fields?, message? }` answer as a refusal. */
export function refusalFrom(o: Record<string, unknown>): DeckRefusal {
  const code = str(o.code);
  if (code === 'deck_limit') return new DeckRefusal('deck_limit', str(o.message) || DECK_LIMIT_SENTENCE);
  return new DeckRefusal((KNOWN as readonly string[]).includes(code) ? (code as RefusalCode) : 'failed', code || 'failed', flagsOf(o.fields));
}

const DECK_COLUMNS = 'id,title,topic,cards,source,status,hidden_reason,share_code,shared_at,plays,last_played_at,created_at,updated_at';

/** The part of the Supabase client the deck repository calls (its `db.schema` is the app's schema). */
export type DeckClient = Pick<AppClient, 'from' | 'rpc'>;

/** The live site's decks: the table through row level security and `decks_guard`, and the schema's functions. */
export class SupabaseDeckRepository implements DeckRepository {
  /**
   * `token`: the token of the person this repository is for, chosen at each request (RTT-1, D-169): a request for a
   * person who is not the page's, or with no session of theirs, is not sent and fails. Without it (tests) the client's
   * own session goes.
   */
  constructor(
    private readonly client: DeckClient,
    private readonly token?: () => Promise<string | null>,
  ) {}

  private async call(fn: string, args?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.rpc(fn, args), t);
    if (error) throw refusalOf(error);
    if (!data || typeof data !== 'object') throw new Error(`${fn}: no answer`);
    const o = data as Record<string, unknown>;
    if (o.ok === false) throw refusalFrom(o);
    return o;
  }

  async adultConfirmed(): Promise<boolean> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.from('people').select('adult_confirmed_at').limit(1), t);
    if (error) throw refusalOf(error);
    return Array.isArray(data) && data.length > 0 && typeof (data[0] as { adult_confirmed_at?: unknown }).adult_confirmed_at === 'string';
  }

  async confirmAdult(): Promise<void> {
    await this.call('confirm_adult');
  }

  async list(): Promise<SavedDeck[]> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.from('decks').select(DECK_COLUMNS).order('updated_at', { ascending: false }).order('id', { ascending: true }), t);
    if (error) throw refusalOf(error);
    return ((data ?? []) as Record<string, unknown>[]).map(deckFromRow);
  }

  async get(id: string): Promise<SavedDeck | undefined> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.from('decks').select(DECK_COLUMNS).eq('id', id).limit(1), t);
    if (error) throw refusalOf(error);
    const row = (data ?? [])[0] as Record<string, unknown> | undefined;
    return row ? deckFromRow(row) : undefined;
  }

  async create(d: DeckInput): Promise<SavedDeck> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.from('decks').insert(rowOf(d)).select(DECK_COLUMNS), t);
    if (error) throw refusalOf(error);
    const row = (data ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) throw new Error('decks: no row came back');
    return deckFromRow(row);
  }

  async update(id: string, d: DeckInput): Promise<SavedDeck> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.from('decks').update(rowOf(d)).eq('id', id).select(DECK_COLUMNS), t);
    if (error) throw refusalOf(error);
    const row = (data ?? [])[0] as Record<string, unknown> | undefined;
    if (!row) throw new DeckRefusal('no_such_deck');
    return deckFromRow(row);
  }

  async remove(id: string): Promise<void> {
    const t = await tokenOrRefuse(this.token);
    // RTT-3: row level security deletes nothing of another person's and answers no error, so the rows that went are read.
    const { data, error } = await withToken(this.client.from('decks').delete().eq('id', id).select('id'), t);
    if (error) throw refusalOf(error);
    if (!Array.isArray(data) || data.length === 0) throw new DeckRefusal('no_such_deck');
  }

  async share(id: string): Promise<string> {
    const o = await this.call('share_deck', { deck_id: id });
    if (typeof o.share_code !== 'string') throw new Error('share_deck: no code');
    return o.share_code;
  }

  async unshare(id: string): Promise<void> {
    await this.call('unshare_deck', { deck_id: id });
  }

  async shared(code: string): Promise<SharedView> {
    const t = await tokenOrRefuse(this.token);
    const { data, error } = await withToken(this.client.rpc('shared_deck', { code }), t);
    if (error) throw refusalOf(error);
    return sharedFrom(data);
  }

  async copyShared(code: string): Promise<string> {
    const o = await this.call('copy_shared_deck', { code });
    if (typeof o.deck_id !== 'string') throw new Error('copy_shared_deck: no deck');
    return o.deck_id;
  }

  async exportData(): Promise<Record<string, unknown>> {
    const rest: Record<string, unknown> = { ...(await this.call('export_my_data')) };
    delete rest.ok;
    return rest;
  }

  async deleteAll(): Promise<number> {
    const o = await this.call('delete_my_data');
    return typeof o.deleted === 'number' ? o.deleted : 0;
  }
}

/** The four columns an owner writes; an empty topic note is stored as null. */
function rowOf(d: DeckInput): Record<string, unknown> {
  return { title: d.title, topic: d.topic ? d.topic : null, cards: d.cards.map((c) => (c.h ? { t: c.t, h: c.h } : { t: c.t })), source: d.source };
}

// ---- The in-memory stand-in -------------------------------------------------------------------------------------

export interface MemoryPerson {
  adultConfirmedAt: string | null;
  shareBlockedAt: string | null;
  firstSeen: string;
  lastSeen?: string;
  email?: string;
  name?: string;
}

export interface MemoryDeck extends SavedDeck {
  owner: string;
}

/** A report as `reports` holds it (section 5): the reporter as a hash of the device's id and the deck's. */
export interface MemoryReport {
  deckId: string;
  reporter: string;
  reason: string;
  note: string | null;
  createdAt: string;
  dismissedAt: string | null;
}

/**
 * What the database holds, in one page: people and decks, for any number of fake people (the tests and `vite
 * preview`). Each person's InMemoryDeckRepository reads and writes it with the rules of migration 0001 that the
 * page meets (the adult confirmation, 50 decks, the shapes and lengths, the kid-safe check of a shared deck's edit
 * and at sharing, with the browser's list), so the page cannot tell it from the live one.
 */
export class MemoryWorld {
  readonly people = new Map<string, MemoryPerson>();
  readonly decks = new Map<string, MemoryDeck>();
  readonly reports: MemoryReport[] = [];
  /** `platform.admins`. */
  readonly admins = new Set<string>();
  /** The terms an admin added (`admin_add_blocked_term`), which the browser's frozen list does not hold. */
  readonly terms: Term[] = [];
  /** Every call, as "person fn", for tests that count what the page asked. */
  readonly calls: string[] = [];
  /** A hook to hold a call until its promise settles (a call in flight across a change of person). */
  hold?: (fn: string) => Promise<void> | void;
  private last = 0;

  constructor(
    private readonly clock: () => number = () => Date.now(),
    readonly randomCode: () => string = randomShareCode,
  ) {}

  /** A time after every earlier one, so "newest-changed first" is a strict order. */
  stamp(): string {
    this.last = Math.max(this.clock(), this.last + 1);
    return new Date(this.last).toISOString();
  }

  /** A person who has used the app and, with `adult`, confirmed they are an adult. */
  addPerson(id: string, adult = false): void {
    const at = this.stamp();
    this.people.set(id, { adultConfirmedAt: adult ? at : null, shareBlockedAt: null, firstSeen: at });
  }

  repository(person: string): InMemoryDeckRepository {
    return new InMemoryDeckRepository(this, person);
  }

  /** Deletes a deck and, as `on delete cascade` does, its reports. */
  dropDeck(id: string): void {
    this.decks.delete(id);
    for (let i = this.reports.length - 1; i >= 0; i--) if (this.reports[i].deckId === id) this.reports.splice(i, 1);
  }

  /** The browser's list and the terms an admin added: the database's list. */
  allTerms(): Term[] {
    return [...listTerms(), ...this.terms];
  }

  /** The shared deck with this code, or undefined. */
  byCode(code: string): MemoryDeck | undefined {
    return [...this.decks.values()].find((x) => x.shareCode === code);
  }

  /** A share code no deck has. */
  freshCode(): string {
    let code = this.randomCode();
    while (this.byCode(code)) code = this.randomCode();
    return code;
  }
}

/** A 12-character code from the 31-letter alphabet (section 4), from the browser's random source. */
export function randomShareCode(): string {
  const alphabet = LIMITS.shareCodeAlphabet;
  const bytes = new Uint8Array(LIMITS.shareCodeLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

const len = (s: string) => Array.from(s).length;
const blank = (s: string) => s.replace(/[ \t\r\n]/g, '') === '';

/** The shape and lengths `decks_guard` checks, with the field it names. */
function shapeError(d: DeckInput): DeckRefusal | null {
  if (len(d.title) < 1 || len(d.title) > LIMITS.deckTitle || blank(d.title)) return new DeckRefusal('bad_deck', 'Title');
  if (len(d.topic) > LIMITS.topicNote) return new DeckRefusal('bad_deck', 'Topic note');
  if (d.cards.length > LIMITS.cardsPerDeck) return new DeckRefusal('bad_deck', 'Cards');
  for (let i = 0; i < d.cards.length; i++) {
    const c = d.cards[i];
    if (len(c.t) < 1 || len(c.t) > LIMITS.cardText || blank(c.t)) return new DeckRefusal('bad_deck', `Card ${i + 1}`);
    if (c.h !== undefined && len(c.h) > LIMITS.hintText) return new DeckRefusal('bad_deck', `Card ${i + 1}'s clue`);
  }
  if (!SOURCES.includes(d.source)) return new DeckRefusal('bad_deck', 'Source');
  return null;
}

/** The kid-safe refusal for a deck's texts, or null: `not_kid_safe`, or `bad_card` when only links fail. */
export function kidSafeError(d: Pick<DeckInput, 'title' | 'topic' | 'cards'>, terms?: readonly Term[]): DeckRefusal | null {
  const r = checkDeck(d.title, d.topic, d.cards, terms);
  if (r.ok) return null;
  return new DeckRefusal(r.flags.some((f) => f.category !== 'link') ? 'not_kid_safe' : 'bad_card', 'not_kid_safe', r.flags);
}

export const copyCards = (cards: readonly CardIn[]) => cards.map((c) => (c.h ? { t: c.t, h: c.h } : { t: c.t }));
/** The owner's view of a stored deck, read as the live repository reads a row (`drawable` on every text). */
const view = (d: MemoryDeck): SavedDeck => {
  const rest: Partial<MemoryDeck> = { ...d };
  delete rest.owner;
  return { ...(rest as SavedDeck), title: drawable(d.title), topic: drawable(d.topic), cards: cardsOf(d.cards) };
};

export class InMemoryDeckRepository implements DeckRepository {
  constructor(
    private readonly world: MemoryWorld,
    readonly person: string,
  ) {}

  private note(fn: string) {
    this.world.calls.push(`${this.person} ${fn}`);
  }

  private own(id: string): MemoryDeck | undefined {
    const d = this.world.decks.get(id);
    return d && d.owner === this.person ? d : undefined;
  }

  async adultConfirmed(): Promise<boolean> {
    this.note('adultConfirmed');
    return !!this.world.people.get(this.person)?.adultConfirmedAt;
  }

  async confirmAdult(): Promise<void> {
    this.note('confirm_adult');
    const p = this.world.people.get(this.person);
    if (!p) this.world.people.set(this.person, { adultConfirmedAt: this.world.stamp(), shareBlockedAt: null, firstSeen: this.world.stamp() });
    else if (!p.adultConfirmedAt) p.adultConfirmedAt = this.world.stamp();
  }

  async list(): Promise<SavedDeck[]> {
    this.note('list');
    return [...this.world.decks.values()]
      .filter((d) => d.owner === this.person)
      .sort((a, b) => (a.updatedAt === b.updatedAt ? (a.id < b.id ? -1 : 1) : a.updatedAt < b.updatedAt ? 1 : -1))
      .map(view);
  }

  async get(id: string): Promise<SavedDeck | undefined> {
    this.note('get');
    const d = this.own(id);
    return d ? view(d) : undefined;
  }

  async create(input: DeckInput): Promise<SavedDeck> {
    this.note('create');
    if (!this.world.people.get(this.person)?.adultConfirmedAt) throw new DeckRefusal('adult_not_confirmed');
    if ([...this.world.decks.values()].filter((d) => d.owner === this.person).length >= LIMITS.decksPerPerson) throw new DeckRefusal('deck_limit', DECK_LIMIT_SENTENCE);
    const bad = shapeError(input);
    if (bad) throw bad;
    const at = this.world.stamp();
    const d: MemoryDeck = {
      id: newId(),
      owner: this.person,
      title: input.title,
      topic: input.topic,
      cards: copyCards(input.cards),
      source: input.source,
      status: 'ok',
      hiddenReason: null,
      shareCode: null,
      sharedAt: null,
      plays: 0,
      lastPlayedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    this.world.decks.set(d.id, d);
    return view(d);
  }

  async update(id: string, input: DeckInput): Promise<SavedDeck> {
    this.note('update');
    const d = this.own(id);
    if (!d) throw new DeckRefusal('no_such_deck');
    const bad = shapeError(input);
    if (bad) throw bad;
    const changed = d.title !== input.title || d.topic !== input.topic || JSON.stringify(d.cards) !== JSON.stringify(copyCards(input.cards));
    if (changed && d.shareCode) {
      const unsafe = kidSafeError(input, this.world.allTerms());
      if (unsafe) throw unsafe;
    }
    const moved = changed || d.source !== input.source;
    Object.assign(d, { title: input.title, topic: input.topic, cards: copyCards(input.cards), source: input.source });
    if (moved) d.updatedAt = this.world.stamp();
    return view(d);
  }

  async remove(id: string): Promise<void> {
    this.note('remove');
    if (!this.own(id)) throw new DeckRefusal('no_such_deck');
    this.world.dropDeck(id);
  }

  async share(id: string): Promise<string> {
    this.note('share_deck');
    const d = this.own(id);
    if (!d) throw new DeckRefusal('no_such_deck');
    const p = this.world.people.get(this.person);
    if (!p?.adultConfirmedAt) throw new DeckRefusal('adult_not_confirmed');
    if (p.shareBlockedAt) throw new DeckRefusal('sharing_blocked');
    if (d.status === 'hidden') throw new DeckRefusal('deck_hidden');
    if (d.cards.length < LIMITS.minCardsToPlay) throw new DeckRefusal('too_few_cards');
    const unsafe = kidSafeError(d, this.world.allTerms());
    if (unsafe) throw unsafe;
    if (!d.shareCode) {
      d.shareCode = this.world.freshCode();
      d.sharedAt = this.world.stamp();
    }
    return d.shareCode;
  }

  async unshare(id: string): Promise<void> {
    this.note('unshare_deck');
    const d = this.own(id);
    if (!d) throw new DeckRefusal('no_such_deck');
    d.shareCode = null;
    d.sharedAt = null;
  }

  async shared(code: string): Promise<SharedView> {
    this.note('shared_deck');
    return sharedOf(this.world, code);
  }

  async copyShared(code: string): Promise<string> {
    this.note('copy_shared_deck');
    await this.world.hold?.('copy_shared_deck');
    const d = this.world.byCode(code);
    if (!d) throw new DeckRefusal('not_found');
    if (d.status === 'hidden') throw new DeckRefusal('deck_hidden');
    if (!this.world.people.get(this.person)?.adultConfirmedAt) throw new DeckRefusal('adult_not_confirmed');
    if ([...this.world.decks.values()].filter((x) => x.owner === this.person).length >= LIMITS.decksPerPerson) throw new DeckRefusal('deck_limit', DECK_LIMIT_SENTENCE);
    const at = this.world.stamp();
    const copy: MemoryDeck = {
      id: newId(),
      owner: this.person,
      title: Array.from(`Copy of ${d.title}`).slice(0, LIMITS.deckTitle).join(''),
      topic: d.topic,
      cards: copyCards(d.cards),
      source: 'copied',
      status: 'ok',
      hiddenReason: null,
      shareCode: null,
      sharedAt: null,
      plays: 0,
      lastPlayedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    this.world.decks.set(copy.id, copy);
    return copy.id;
  }

  async exportData(): Promise<Record<string, unknown>> {
    this.note('export_my_data');
    const p = this.world.people.get(this.person);
    const decks = [...this.world.decks.values()]
      .filter((d) => d.owner === this.person)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
      .map((d) => ({
        id: d.id,
        title: d.title,
        topic: d.topic || null,
        cards: copyCards(d.cards),
        source: d.source,
        status: d.status,
        hidden_reason: d.hiddenReason,
        shared: d.shareCode !== null,
        share_code: d.shareCode,
        shared_at: d.sharedAt,
        plays: d.plays,
        last_played_at: d.lastPlayedAt,
        created_at: d.createdAt,
        updated_at: d.updatedAt,
      }));
    return {
      format: 'share-a-deck-export-1',
      exported_at: new Date().toISOString(),
      person: p ? { first_seen: p.firstSeen, last_seen: p.firstSeen, adult_confirmed_at: p.adultConfirmedAt, share_blocked_at: p.shareBlockedAt } : null,
      decks,
    };
  }

  async deleteAll(): Promise<number> {
    this.note('delete_my_data');
    let n = 0;
    for (const [id, d] of this.world.decks) {
      if (d.owner === this.person) {
        this.world.dropDeck(id);
        n++;
      }
    }
    return n;
  }
}

/** What `shared_deck(code)` answers from the in-memory world. */
export function sharedOf(world: MemoryWorld, code: string): SharedView {
  const d = world.byCode(code);
  if (!d) return { status: 'not_found' };
  if (d.status === 'hidden') return { status: 'hidden' };
  return { status: 'ok', title: drawable(d.title), topic: drawable(d.topic), cards: cardsOf(d.cards), plays: d.plays };
}
