/**
 * The page (SPEC.md section 4, screens 1 to 8, 10 and 15): one object holding the state of the person shown, drawn
 * again after every change.
 *
 * Change of person (AC-20; section 5, "Two tabs and a change of person"): the page remembers the person it shows.
 * A sign-in event for someone else, or a sign-out, drops everything of the last person (grid taps, the card and its
 * Undo, lists, names, status, a made invitation and its code) and stops the answers in flight from landing: each
 * async step checks the generation it started in, and each reading answer's `me`. Every write sends the person shown
 * as `p_me`, so a write begun for A after B signed in elsewhere is refused with `session_changed` and writes nothing.
 * A sign-in event for the same person (a tab shown again) keeps everything.
 *
 * Two tabs (AC-21): when the tab gets the focus again, the status, the card's queue and the list are read again; the
 * grid keeps its taps, and "Next" only ever adds seen (tap_marks keeps a rating another tab saved).
 */
import { h, type Child } from './dom';
import { aboutPage } from './about';
import { BackendError, type Backend, type Card, type DisagreeItem, type Intent, type Mark, type NewAnswer, type NewItem, type Partner, type QueueCard, type ShowAnswer, type ShowItem, type Status, type TestResult, type TitlePage } from '../app/backend';
import { ImportPage } from './import-page';
import { codeFromHash, forgetCode, freshHeld, inviteLink, keepCode, keptCode, normalizeCode, type HeldCode, type KeyStore } from '../core/invite';
import { acceptText, APP_NAME, episodesLine, KEYS, keepText, lovedText, needMore, newDetails, partnerNotReady, PROMISE, RATINGS, ratingLabel, reasonText, shareText, showMeEmpty, showMeLead, showOff, showThem, showThemEmpty, showThemLead, SKIP_LABEL, T, testText, togetherAsk, togetherNote, togetherText } from '../core/words';
import { DECADES, DEFAULT_DECADE, GRID_LANGUAGES, isGridLanguage, MAX_DETAIL_IDS, TOP_PAGES, type Decade, type DetailItem, type Media, type TitleItem } from '../core/title';

export type Route = 'home' | 'rate' | 'card' | 'lists' | 'new' | 'show' | 'disagree' | 'ratings' | 'import' | 'pair' | 'about';
const ROUTES: Route[] = ['rate', 'card', 'lists', 'new', 'show', 'disagree', 'ratings', 'import', 'pair', 'about'];
/** The routes under Lists (screens 8, 9 and 13). */
const LIST_ROUTES: Route[] = ['lists', 'new', 'show', 'disagree', 'ratings'];
/** Where this browser keeps the decades picked (AC-27). */
export const DECADES_KEY = 'movie-recommender.decades';
/** The most of the other's rated titles one grid screen mixes in, with sharing on for both (AC-33). */
export const MIX_MAX = 6;
export const POSTER_BASE = 'https://image.tmdb.org/t/p/w342';
/** Titles per grid screen (AC-9). */
export const GRID_SIZE = 20;
/** The most list pages one grid screen reads to fill itself once it has found a title with no mark. */
export const GRID_PAGE_TRIES = 10;
/**
 * The most list pages one grid screen reads while it has found nothing (every title on them marked, as after 10
 * screens and a reload, R1.1-2). Past it the screen says so and offers "Look further", which goes on from the next
 * page; "No more titles" is said only when TMDB's list has ended.
 */
export const GRID_RUN_PAGES = 30;
/** AC-52: the most candidates whose details one visit fetches (a visit: one page load, per kind). */
export const CANDIDATE_DETAILS = 100;
/** AC-52: the most rounds of missing_details (40 titles each) one run takes to complete the person's own rated titles:
 * 250 × 40 is 10,000, the most marks a person can hold (AC-25), so every rated title is reached (the re-check of AC-52). */
export const OWN_DETAIL_ROUNDS = 250;
/** AC-52: a run of own details stops after this many fetching rounds in a row that save nothing (TMDB down, D-110). */
export const OWN_IDLE_ROUNDS = 2;
/** The most titles a run passes over after they could not be fetched (missing_details' p_skip, D-110). */
export const MAX_SKIP = 200;
/** TMDB's most-voted list is read this many pages at a time. */
export const TOP_PARALLEL = 5;

export interface Person {
  id: string;
  email: string | null;
}

export interface AuthSource {
  /** The person in this browser's sign-in now (throws when it cannot be read). */
  current(): Promise<Person | null>;
  /** Calls back on every sign-in event (the template's client), with the person or null. */
  subscribe(cb: (p: Person | null) => void): () => void;
  signOut(): Promise<unknown>;
}

export interface AppDeps {
  root: HTMLElement;
  backend: Backend | null;
  auth: AuthSource | null;
  storage: KeyStore | null;
  win: Window;
  now: () => number;
  /** Mounts the template's sign-in panel into the header's slot. */
  mountSignIn?: (slot: HTMLElement) => void;
  /** Copies text (the invitation link); default the clipboard. */
  copy?: (text: string) => Promise<void>;
  /** Saves a file (AC-35, "Download my data"); default a download link the page clicks. */
  download?: (name: string, text: string) => void;
}

/** A poster on the grid: from TMDB's list (with its title item, saved with the mark) or the other's (stored already). */
interface GridItem {
  media: Media;
  id: number;
  name: string;
  year: number | null;
  poster: string | null;
  title: TitleItem | null;
}

/** Where one list (a decade, in one language or any) has got to in this page load. */
interface GridSource {
  /** Unmarked titles read but not yet shown. */
  buffer: GridItem[];
  nextPage: number;
  exhausted: boolean;
}

interface GridState {
  items: GridItem[];
  taps: Set<string>;
  /**
   * Every key put on a screen in this page load, of every list: a title is shown once. A screen put back by a change
   * of decades or language leaves it, so the new list can show those titles (R2.2-4); titles read but only buffered
   * are not in it, and are skipped when taken from the buffer if another list has shown them meanwhile.
   */
  shown: Set<string>;
  sources: Record<string, GridSource>;
  /** Which of the decades picked the next screen comes from (AC-27: each screen from one of them, in turn). */
  turn: number;
  /** The decade the screen shown came from, and the key of its list. */
  decade: number;
  source: string;
  /** Every list picked has ended. */
  exhausted: boolean;
  /** 'down': TMDB's list could not be read; 'error': the database refused or could not be reached. */
  state: 'idle' | 'loading' | 'ok' | 'down' | 'error';
  busy: boolean;
  message: string;
  /** Bumped by a change of decades, language or sharing: a load begun before it drops its result (AC-27, AC-28). */
  gen: number;
}

interface CardState {
  queue: QueueCard[];
  waiting: number;
  state: 'idle' | 'loading' | 'ok' | 'error';
  busy: boolean;
  message: string;
  undo: QueueCard[];
  /** Bumped by every press and Undo: a queue read begun before it is dropped. */
  version: number;
  /** The queue's titles the person keeps to themselves (AC-37), from my_marks. */
  kept: Set<string>;
  /**
   * Bumped by each read of `kept` and each save of the card's own "Keep to myself": an answer is kept only while its
   * number is the latest, so neither an older read nor one read before a press overwrites what is newer (R2.2-2).
   */
  keptGen: number;
  /** Reads of `kept` in flight: a save of the card's own box that drops one reads again (R2.3-1). */
  keptReading: number;
}

interface LikedItem extends Card {
  mine: number;
  theirs: number;
}

interface LikedState {
  filter: Media | null;
  items: LikedItem[];
  more: boolean;
  state: 'idle' | 'loading' | 'ok' | 'error';
  busy: boolean;
  /** The partner the items were computed with, as both_liked's own answer names them (R1.2-1). */
  partner: Partner | null;
  /** AC-30: "Both liked" gets the same language filter as "Your ratings". */
  language: string | null;
  /** Status re-reads since the list last agreed with the status (R1.3-1: at most one, then an error). */
  rereads: number;
}

/** "Your ratings" (AC-30). */
interface RatingItem extends Card {
  rating: number | null;
  skipped: boolean;
  private: boolean;
  /** The person pressed "We watched this together" on it (AC-49). */
  together: boolean;
}
interface RatingsState {
  media: Media | null;
  /** null any, 1 to 4, or 0 (not rated yet). */
  rating: number | null;
  language: string | null;
  items: RatingItem[];
  more: boolean;
  state: 'idle' | 'loading' | 'ok' | 'error';
  busy: boolean;
  message: string;
}
/** Screen 13, "New for both" (AC-52 to AC-61): one kind at a time, films and series apart. */
interface NewState {
  kind: Media;
  /** 'alone': no partner now (no_partner). */
  state: 'idle' | 'working' | 'ok' | 'error' | 'alone';
  /** What the screen is doing while it works (AC-61). */
  step: string;
  answer: NewAnswer | null;
  /** Some titles' details could not be fetched: it ranks what it has and says so (AC-61). */
  partial: boolean;
  test: { state: 'idle' | 'loading' | 'ok' | 'error'; result: TestResult | null };
}
function freshNew(kind: Media = 'movie'): NewState {
  return { kind, state: 'idle', step: '', answer: null, partial: false, test: { state: 'idle', result: null } };
}
/** Screen 13, "Show each other" (AC-62 to AC-64, AC-67): both lists from one show_lists call, one offset for both. */
interface ShowState {
  filter: Media | null;
  on: boolean;
  forMe: ShowItem[];
  forThem: Card[];
  moreForMe: boolean;
  moreForThem: boolean;
  /** 'alone': no partner now (no_partner). */
  state: 'idle' | 'loading' | 'ok' | 'error' | 'alone';
  busy: boolean;
  /** The partner the lists were computed with, as show_lists' own answer names them (as Both liked, R1.2-1). */
  partner: Partner | null;
  rereads: number;
}
function freshShow(filter: Media | null = null): ShowState {
  return { filter, on: false, forMe: [], forThem: [], moreForMe: false, moreForThem: false, state: 'idle', busy: false, partner: null, rereads: 0 };
}

/**
 * R5.1-2: the offset of the next "Show more", one for both lists (the show_lists row). A drawn Show me title marked seen
 * or "Not for me" has left the server's list, so the rows after it moved up: Show me's next row is at the number of
 * drawn titles still in it. Show <name>'s is at the number drawn. The smaller of the two, among the lists that have
 * more, skips nothing in either; the rows the other list gets again are dropped by appendNew.
 */
function nextShowOffset(v: ShowState): number {
  const mine = v.forMe.filter((x) => !x.seen && x.intent !== 'not_for_me').length;
  const cands = [...(v.moreForMe ? [mine] : []), ...(v.moreForThem ? [v.forThem.length] : [])];
  return cands.length ? Math.min(...cands) : mine;
}

/** The rows of a "Show more" page not already drawn (R5.1-2). */
function appendNew<X extends { media: Media; id: number }>(drawn: X[], page: X[]): X[] {
  const have = new Set(drawn.map(keyOf));
  return [...drawn, ...page.filter((x) => !have.has(keyOf(x)))];
}
/** Screen 13, "We disagree" (AC-65, AC-67). */
interface DisagreeState {
  filter: Media | null;
  items: DisagreeItem[];
  more: boolean;
  state: 'idle' | 'loading' | 'ok' | 'error';
  busy: boolean;
  partner: Partner | null;
  rereads: number;
}
function freshDisagree(filter: Media | null = null): DisagreeState {
  return { filter, items: [], more: false, state: 'idle', busy: false, partner: null, rereads: 0 };
}
/** The person's own intent on a suggested or shown title: a press in this view, else what the list's read said. */
const intentOf = (x: { want: boolean; intent?: Intent }): Intent => (x.intent !== undefined ? x.intent : x.want ? 'want' : null);

function freshRatings(over: Partial<RatingsState> = {}): RatingsState {
  return { media: null, rating: null, language: null, items: [], more: false, state: 'idle', busy: false, message: '', ...over };
}

const keyOf = (t: { media: Media; id: number }) => `${t.media}:${t.id}`;
/** The same partner: the same name and the same key (a name alone can be shared, or "your partner"). */
const samePartner = (a: Partner | null | undefined, b: Partner | null | undefined) => (a?.name ?? null) === (b?.name ?? null) && (a?.key ?? null) === (b?.key ?? null);
const kindWord = (k: Media) => (k === 'movie' ? 'Films' : 'Series');

function freshGrid(): GridState {
  return { items: [], taps: new Set(), shown: new Set(), sources: {}, turn: 0, decade: DEFAULT_DECADE, source: '', exhausted: false, state: 'idle', busy: false, message: '', gen: 0 };
}
const gridItem = (t: TitleItem): GridItem => ({ media: t.media, id: t.id, name: t.name, year: t.year, poster: t.poster, title: t });
const sourceKey = (decade: number, language: string | null) => `${decade}|${language ?? ''}`;

/** The decades kept in this browser, or the default (AC-27). */
export function keptDecades(store: KeyStore | null): Decade[] {
  try {
    const raw = JSON.parse(store?.getItem(DECADES_KEY) ?? 'null') as unknown;
    if (Array.isArray(raw)) {
      const got = DECADES.filter((d) => raw.includes(d));
      if (got.length) return got;
    }
  } catch {
    // unreadable: the default
  }
  return [DEFAULT_DECADE];
}
function freshLiked(filter: Media | null = null, language: string | null = null): LikedState {
  return { filter, items: [], more: false, state: 'idle', busy: false, partner: null, language, rereads: 0 };
}
function freshCard(): CardState {
  return { queue: [], waiting: 0, state: 'idle', busy: false, message: '', undo: [], version: 0, kept: new Set(), keptGen: 0, keptReading: 0 };
}

export class App {
  private readonly d: AppDeps;
  private readonly main: HTMLElement;
  private readonly nav: HTMLElement;
  /** undefined until the first sign-in answer; null when nobody is signed in. */
  person: Person | null | undefined = undefined;
  private authFailed = false;
  /** Bumped at every change of person: an answer from an older generation is dropped. */
  private gen = 0;
  status: Status | null = null;
  private statusState: 'idle' | 'loading' | 'ok' | 'error' = 'idle';
  route: Route = 'home';
  kind: Media = 'movie';
  private grid: Record<Media, GridState> = { movie: freshGrid(), tv: freshGrid() };
  private card: Record<Media, CardState> = { movie: freshCard(), tv: freshCard() };
  private liked: LikedState = freshLiked();
  private ratings: RatingsState = freshRatings();
  private news: NewState = freshNew();
  private show: ShowState = freshShow();
  private disagree: DisagreeState = freshDisagree();
  /** "Want to see" and "Not for me" saves in flight, by title key, with the value being saved (AC-66; as `keeping`). */
  private intending = new Map<string, Intent>();
  /** "Seen it" saves in flight, by title key (CR-44); the title's buttons cannot be pressed meanwhile. */
  private seeing = new Set<string>();
  /** What the last "Want to see" or "Not for me" press could not do, shown on the screen it was pressed on. */
  private intentMessage = '';
  /**
   * AC-52: the kinds whose well-known titles and candidates' details this page load has fetched, with whether every
   * fetch worked. Once per visit (a page load), so at most CANDIDATE_DETAILS candidates a visit per kind.
   */
  private prepared = new Map<Media, boolean>();
  /** AC-52: this visit's completion of the person's own rated titles' details: true when every fetch worked. */
  private ownRun: Promise<boolean> | null = null;
  /** The decades picked (AC-27), kept in this browser; the language filter (AC-28), for this page only. */
  decades: Decade[];
  language: string | null = null;
  /** "Delete my data" (AC-16): the confirmation asked, the word typed, and the call's state. */
  private data = { confirm: false, typed: '', busy: false, message: '' };
  private shareBusy = false;
  /** Keys whose stale listing this page load has already asked /api/details for (AC-36). */
  private refreshed = new Set<string>();
  /**
   * "Keep to myself" saves in flight, by title key, with the value being saved (CR-20): the title's box shows that
   * value and cannot be changed until the answer lands; then it shows what the database holds.
   */
  private keeping = new Map<string, boolean>();
  /** "We watched this together" saves in flight, by title key, with the value being saved (as `keeping`). */
  private pressing = new Map<string, boolean>();
  /** Screen 11, the import: one per person shown (AC-20's import row). */
  private imp: ImportPage;
  private invite: { code: string | null; state: 'idle' | 'loading' | 'ok' | 'invalid' | 'error'; name: string; busy: boolean; message: string } = { code: null, state: 'idle', name: '', busy: false, message: '' };
  private made: { code: string; link: string; copied: boolean } | null = null;
  /** The invitation code, only while the browser could not store it (R1.1-5, R1.2-2); the hour applies to it too. */
  private held: HeldCode | null = null;
  private pair = { busy: false, message: '', confirm: null as null | 'leave' | 'remove' };
  private typedCode = '';
  private typedMessage = '';
  private readonly stops: (() => void)[] = [];

  constructor(deps: AppDeps) {
    this.d = deps;
    this.decades = keptDecades(deps.storage);
    this.imp = this.newImport();
    const root = deps.root;
    root.replaceChildren();
    const slot = h('div', { class: 'signin-slot', role: 'region', 'aria-label': 'Account' });
    const header = h('header', { class: 'top-bar' },
      h('a', { class: 'brand', href: '#/' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), APP_NAME),
      h('hw-theme-toggle' as 'div'),
      slot,
    );
    this.nav = h('nav', { class: 'nav', 'aria-label': 'Main' });
    this.main = h('main', { id: 'main', class: 'main' });
    root.append(header, this.nav, this.main);
    if (deps.auth && deps.mountSignIn) deps.mountSignIn(slot);
    else if (!deps.auth) slot.append(h('span', { class: 'muted small' }, 'Sign-in is not set up in this build.'));
  }

  /** Starts: reads the invitation in the address, the route, and the sign-in. */
  start(): void {
    const w = this.d.win;
    this.decades = keptDecades(this.d.storage);
    this.takeInviteFromHash();
    this.route = this.routeFromHash(w.location.hash);
    const onHash = () => this.onHash();
    const onFocus = () => this.onFocus();
    const onVisible = () => {
      if (w.document.visibilityState === 'visible') this.onFocus();
    };
    const onKey = (e: KeyboardEvent) => this.onKey(e);
    w.addEventListener('hashchange', onHash);
    w.addEventListener('focus', onFocus);
    w.document.addEventListener('visibilitychange', onVisible);
    w.document.addEventListener('keydown', onKey);
    this.stops.push(() => {
      w.removeEventListener('hashchange', onHash);
      w.removeEventListener('focus', onFocus);
      w.document.removeEventListener('visibilitychange', onVisible);
      w.document.removeEventListener('keydown', onKey);
    });
    this.render();
    if (!this.d.auth) {
      this.setPerson(null);
      return;
    }
    this.stops.push(this.d.auth.subscribe((p) => this.setPerson(p)));
    this.d.auth.current().then(
      (p) => this.setPerson(p),
      () => {
        if (this.person === undefined) {
          this.authFailed = true;
          this.render();
        }
      },
    );
  }

  /** Stops listening (a page that is gone); an answer still in flight draws nothing. */
  stop(): void {
    for (const f of this.stops.splice(0)) f();
    this.gen += 1;
  }

  // ---- the person ------------------------------------------------------------------------------------------------

  /** A sign-in answer. The same person again keeps everything (a tab shown again sends SIGNED_IN). */
  setPerson(p: Person | null): void {
    const before = this.person;
    if (before !== undefined && (before?.id ?? null) === (p?.id ?? null)) return;
    this.authFailed = false;
    // The invitation code, stored or held in memory, stays across the first sign-in answer and a sign-in from nobody
    // (for its hour, R1.1-5, R1.2-2). A sign-out, or another person's session taking this one's place without one,
    // drops it in both storage modes (R1.3-3): the next person is never offered the last one's invitation.
    if (before) this.forget();
    this.reset();
    this.person = p;
    if (!p) {
      this.invite = { code: this.codeNow(), state: 'idle', name: '', busy: false, message: '' };
      this.render();
      return;
    }
    this.invite.code = this.codeNow();
    void this.touch();
    void this.loadStatus();
  }

  /** The invitation code in this browser: the stored one, or the one held because it could not be stored. */
  private codeNow(): string | null {
    const now = this.d.now();
    return keptCode(this.d.storage, now) ?? freshHeld(this.held, now);
  }

  /** Forgets the invitation code, stored or held. */
  private forget(): void {
    forgetCode(this.d.storage);
    this.held = null;
  }

  /** Keeps a code: in the browser if it can, else in this page, with the time. */
  private keep(code: string): void {
    const now = this.d.now();
    this.held = keepCode(this.d.storage, code, now) ? null : { code, at: now };
  }

  private newImport(): ImportPage {
    return new ImportPage({
      backend: this.d.backend,
      ticket: () => this.ticket(),
      still: (t) => this.still(t),
      render: () => this.render(),
      resync: () => void this.resync(),
      saved: () => this.afterImport(),
    });
  }

  /** After an import saved: the card of each kind and Your ratings are read again when next shown. */
  private afterImport(): void {
    for (const k of ['movie', 'tv'] as Media[]) {
      const c = this.card[k];
      c.version += 1;
      c.keptGen += 1;
      Object.assign(c, { state: 'idle', queue: [], kept: new Set(), message: '' });
    }
    const l = this.ratings;
    this.ratings = freshRatings({ media: l.media, rating: l.rating, language: l.language });
  }

  /** Drops everything of the person shown. */
  private reset(): void {
    this.gen += 1;
    // the saves in flight belong to the last person: a new map, so a late answer of theirs touches nothing of the next (F2-2)
    this.keeping = new Map();
    this.pressing = new Map();
    this.intending = new Map();
    this.seeing = new Set();
    this.intentMessage = '';
    this.imp = this.newImport();
    this.status = null;
    this.statusState = 'idle';
    this.grid = { movie: freshGrid(), tv: freshGrid() };
    this.card = { movie: freshCard(), tv: freshCard() };
    this.liked = freshLiked();
    this.ratings = freshRatings();
    this.news = freshNew();
    this.show = freshShow();
    this.disagree = freshDisagree();
    this.prepared = new Map();
    this.ownRun = null;
    this.data = { confirm: false, typed: '', busy: false, message: '' };
    this.shareBusy = false;
    this.refreshed = new Set();
    this.invite = { code: null, state: 'idle', name: '', busy: false, message: '' };
    this.made = null;
    this.pair = { busy: false, message: '', confirm: null };
    this.typedCode = '';
    this.typedMessage = '';
    this.kind = 'movie';
  }

  /** The person shown and the generation, for an async step to check when its answer arrives. */
  private ticket(): { me: string; gen: number } | null {
    return this.person ? { me: this.person.id, gen: this.gen } : null;
  }
  private still(t: { me: string; gen: number }): boolean {
    return this.gen === t.gen && this.person?.id === t.me;
  }

  private async touch(): Promise<void> {
    try {
      await this.d.backend?.rpc('touch_person');
    } catch {
      // first and last seen are best effort; the page works without them
    }
  }

  /** After `session_changed`: read the sign-in again; a different person resets the page. */
  private async resync(): Promise<void> {
    try {
      const p = await this.d.auth?.current();
      if (p !== undefined) this.setPerson(p);
    } catch {
      // the next sign-in event will do it
    }
  }

  /** Reads the status; true when it was read (a quiet read that fails draws nothing and says false). */
  private async loadStatus(quiet = false): Promise<boolean> {
    const t = this.ticket();
    if (!t || !this.d.backend) return false;
    if (!quiet) {
      this.statusState = 'loading';
      this.render();
    }
    try {
      const r = await this.d.backend.rpc<Status>('my_status');
      if (!this.still(t)) return false;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      const first = !this.status;
      const old = this.status;
      // the pair changed (elsewhere, or here): a made invitation (used or voided by now) goes. Both liked needs no
      // step here: it is drawn only while its own answer names the partner the status names (R1.1-1, R1.2-1)
      if (old && (old.member !== r.member || !samePartner(old.partner, r.partner))) this.made = null;
      this.status = r;
      this.statusState = 'ok';
      if (first) {
        if (r.member && this.route === 'home') this.route = r.partner ? 'rate' : 'pair';
        else if (!r.member && this.route !== 'about') this.route = 'home';
      }
      if (!r.member && this.invite.code && this.invite.state === 'idle') void this.previewInvite();
      this.render();
      this.loadRoute();
      // AC-52: each visit completes the stored details of the person's own rated titles, in the background
      if (r.member) void this.ownDetails();
      return true;
    } catch {
      if (!this.still(t)) return false;
      if (!quiet) {
        this.statusState = 'error';
        this.render();
      }
      return false;
    }
  }

  // ---- routes --------------------------------------------------------------------------------------------------------

  private routeFromHash(hash: string): Route {
    const m = /^#\/([a-z]+)$/.exec(hash);
    return m && (ROUTES as string[]).includes(m[1]) ? (m[1] as Route) : 'home';
  }

  private takeInviteFromHash(): void {
    const w = this.d.win;
    const code = codeFromHash(w.location.hash);
    if (code === undefined) return;
    // the code leaves the address bar at once, whatever it is
    w.history.replaceState(null, '', w.location.pathname + w.location.search);
    if (code) {
      this.keep(code);
      this.invite = { code, state: 'idle', name: '', busy: false, message: '' };
    }
  }

  private onHash(): void {
    const w = this.d.win;
    if (codeFromHash(w.location.hash) !== undefined) {
      this.takeInviteFromHash();
      if (this.person && this.status && !this.status.member) void this.previewInvite();
      this.render();
      return;
    }
    this.route = this.routeFromHash(w.location.hash);
    if (this.route === 'home' && this.status?.member) this.route = this.status.partner ? 'rate' : 'pair';
    this.render();
    this.loadRoute();
    // the pair may have changed since the status was read (the other accepted, left or was removed): read it again
    if (this.person && this.status) void this.loadStatus(true);
  }

  private go(route: Route): void {
    const w = this.d.win;
    if (w.location.hash !== `#/${route}`) w.location.hash = `#/${route}`;
    else {
      this.route = route;
      this.render();
      this.loadRoute();
    }
  }

  private onFocus(): void {
    if (!this.person || !this.status) return;
    void this.loadStatus(true);
    if (!this.status.member) return;
    if (this.route === 'card') void this.loadCard(this.kind);
    if (this.route === 'lists') void this.loadLiked(false);
    if (this.route === 'show' && this.status.partner) void this.loadShow(false);
    if (this.route === 'disagree' && this.status.partner) void this.loadDisagree(false);
    if (this.route === 'ratings') void this.loadRatings(false);
    if (this.route === 'new' && this.news.state !== 'working' && this.status.partner) void this.loadNew();
  }

  /** Loads what the route shows, when it has not been loaded yet; Both liked and New for both are read again every time (R1.1-1). */
  private loadRoute(): void {
    if (!this.status?.member) return;
    if (this.route === 'rate' && this.grid[this.kind].state === 'idle') void this.loadGrid(this.kind);
    if ((this.route === 'card' || this.route === 'rate') && this.card[this.kind].state === 'idle') void this.loadCard(this.kind);
    if (this.route === 'lists') void this.loadLiked(false);
    if (this.route === 'ratings' && this.ratings.state === 'idle') void this.loadRatings(false);
    // New for both is asked again on every visit, as Both liked is: the other's ratings may have changed elsewhere; the
    // fetching from TMDB runs once a page load (prepared)
    if (this.route === 'new' && this.news.state !== 'working' && this.status.partner) void this.loadNew();
    // Show each other and We disagree are read again on every visit too: the other's ratings and marks change elsewhere
    if (this.route === 'show' && this.status.partner) void this.loadShow(false);
    if (this.route === 'disagree' && this.status.partner) void this.loadDisagree(false);
  }

  // ---- invitations -------------------------------------------------------------------------------------------------

  private async previewInvite(): Promise<void> {
    const t = this.ticket();
    const code = this.invite.code;
    if (!t || !code || !this.d.backend) return;
    this.invite.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ me: string; inviter_name: string }>('preview_invite', { p_code: code });
      if (!this.still(t)) return;
      if (r.ok && r.me === t.me) this.invite = { ...this.invite, state: 'ok', name: r.inviter_name };
      else if (!r.ok && r.error === 'invalid_code') {
        this.forget();
        this.invite = { ...this.invite, code: null, state: 'invalid' };
      } else if (!r.ok && r.error === 'already_member') {
        this.forget();
        this.invite = { ...this.invite, code: null, state: 'idle' };
        void this.loadStatus(true);
      } else this.invite.state = 'error';
    } catch {
      if (this.still(t)) this.invite.state = 'error';
    }
    this.render();
  }

  private async acceptInvite(): Promise<void> {
    const t = this.ticket();
    const code = this.invite.code;
    if (!t || !code || !this.d.backend || this.invite.busy) return;
    this.invite.busy = true;
    this.invite.message = '';
    this.render();
    try {
      const r = await this.d.backend.rpc('accept_invite', { p_me: t.me, p_code: code });
      if (!this.still(t)) return;
      this.invite.busy = false;
      if (r.ok || r.error === 'already_member') {
        this.forget();
        this.invite = { code: null, state: 'idle', name: '', busy: false, message: '' };
        this.status = null;
        this.route = 'home';
        await this.loadStatus();
        return;
      }
      if (r.error === 'session_changed') {
        this.invite.message = T.sessionChanged;
        void this.resync();
      } else if (r.error === 'invalid_code' || r.error === 'group_full') {
        this.forget();
        this.invite = { code: null, state: 'invalid', name: '', busy: false, message: '' };
      } else this.invite.message = T.pairError;
    } catch {
      if (!this.still(t)) return;
      this.invite.busy = false;
      this.invite.message = T.pairError;
    }
    this.render();
  }

  private declineInvite(): void {
    this.forget();
    this.invite = { code: null, state: 'idle', name: '', busy: false, message: '' };
    this.render();
  }

  private useTypedCode(): void {
    const code = normalizeCode(this.typedCode);
    if (!code) {
      this.typedMessage = 'That is not an invitation code. A code has 24 letters and digits.';
      this.render();
      return;
    }
    this.typedMessage = '';
    this.keep(code);
    this.invite = { code, state: 'idle', name: '', busy: false, message: '' };
    void this.previewInvite();
  }

  // ---- pair actions ----------------------------------------------------------------------------------------------------

  private async pairAction(fn: 'start_group' | 'create_invite' | 'leave_group' | 'remove_partner'): Promise<void> {
    const t = this.ticket();
    if (!t || !this.d.backend || this.pair.busy) return;
    this.pair.busy = true;
    this.pair.message = '';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ code?: string }>(fn, { p_me: t.me });
      if (!this.still(t)) return;
      this.pair.busy = false;
      this.pair.confirm = null;
      if (r.ok) {
        if (fn === 'create_invite' && r.code) {
          const w = this.d.win;
          this.made = { code: r.code, link: inviteLink(w.location.origin, w.location.pathname, r.code), copied: false };
        }
        if (fn === 'leave_group' || fn === 'remove_partner') this.clearShared();
        if (fn === 'start_group') this.route = 'pair';
        await this.loadStatus(true);
        this.render();
        return;
      }
      if (r.error === 'session_changed') {
        this.pair.message = T.sessionChanged;
        void this.resync();
      } else if (r.error === 'group_full') this.pair.message = 'Your pair is full.';
      else if (r.error === 'already_member' || r.error === 'no_partner' || r.error === 'not_member') {
        await this.loadStatus(true);
      } else this.pair.message = T.pairError;
    } catch {
      if (!this.still(t)) return;
      this.pair.busy = false;
      this.pair.message = T.pairError;
    }
    this.render();
  }

  /** After leaving or removing: nothing of the pair stays on the page. */
  private clearShared(): void {
    this.liked = freshLiked(this.liked.filter);
    this.show = freshShow(this.show.filter);
    this.disagree = freshDisagree(this.disagree.filter);
    this.made = null;
  }

  private async signOutHere(): Promise<void> {
    try {
      await this.d.auth?.signOut();
    } catch {
      // the panel's own Sign out is there too
    }
  }

  // ---- the grid --------------------------------------------------------------------------------------------------------

  private async loadGrid(kind: Media): Promise<void> {
    const t = this.ticket();
    const g = this.grid[kind];
    if (!t || !this.d.backend || g.state === 'loading') return;
    g.state = 'loading';
    g.message = '';
    this.render();
    // a change of decades, language or sharing while this load runs makes it stale: it keeps nothing, and the
    // change has started a new load for the new choice (AC-27, AC-28)
    const gen = g.gen;
    const live = () => this.still(t) && g.gen === gen;
    const language = this.language;
    const decades = this.decades;
    // worked on copies and kept only when the screen has loaded: a failed load skips nothing (R1.1-4)
    const shown = new Set(g.shown);
    const sources: Record<string, GridSource> = {};
    const sourceOf = (d: number): GridSource => {
      const k = sourceKey(d, language);
      const was = g.sources[k];
      return (sources[k] ??= was ? { buffer: [...was.buffer], nextPage: was.nextPage, exhausted: was.exhausted } : { buffer: [], nextPage: 1, exhausted: false });
    };
    let step: 'titles' | 'marks' = 'marks';
    try {
      let got: GridItem[] = [];
      let mixed: GridItem[] = [];
      let turn = g.turn;
      let decade = decades[turn % decades.length];
      let ended = true;
      // each screen from the next decade in turn; a decade whose list has ended gives its turn to the next
      for (let tried = 0; tried < decades.length; tried++) {
        decade = decades[(g.turn + tried) % decades.length];
        turn = (g.turn + tried) % decades.length;
        const src = sourceOf(decade);
        if (src.exhausted && !src.buffer.length) continue;
        ended = false;
        // AC-33: with title sharing on for both, up to 6 of the other's rated titles of this kind and decade
        mixed = [];
        if (this.status?.share.titles_on) {
          step = 'marks';
          const r = await this.d.backend.rpc<{ me: string; items: Card[] }>('other_rated', { p_media: kind, p_from_year: decade, p_to_year: decade + 9, p_language: language });
          if (!live()) return;
          if (!r.ok || r.me !== t.me) throw new BackendError('server');
          for (const c of r.items.slice(0, MIX_MAX)) {
            if (shown.has(keyOf(c)) || !c.name) continue;
            shown.add(keyOf(c));
            mixed.push({ media: c.media, id: c.id, name: c.name, year: c.year, poster: c.poster, title: null });
          }
        }
        const want = GRID_SIZE - mixed.length;
        got = [];
        while (got.length < want && src.buffer.length) {
          const x = src.buffer.shift()!;
          if (shown.has(keyOf(x))) continue;
          shown.add(keyOf(x));
          got.push(x);
        }
        let tries = 0;
        while (got.length < want && !src.exhausted && tries < (got.length ? GRID_PAGE_TRIES : GRID_RUN_PAGES)) {
          tries += 1;
          step = 'titles';
          const page: TitlePage = await this.d.backend.titles(kind, src.nextPage, decade, language);
          if (!live()) return;
          src.nextPage += 1;
          if (!page.more) src.exhausted = true;
          // a title on two pages as the list moves is shown once: a page is read only when the buffer is empty, so
          // every title taken this load is in `shown` (the function already drops a title listed twice on one page)
          const fresh: TitleItem[] = [];
          for (const x of page.items) {
            if (x.media !== kind || shown.has(keyOf(x))) continue;
            fresh.push(x);
          }
          step = 'marks';
          const marked = await this.marked(fresh, t);
          if (!live()) return;
          for (const x of fresh) {
            if (marked.has(keyOf(x))) continue;
            if (got.length < want) {
              shown.add(keyOf(x));
              got.push(gridItem(x));
            } else src.buffer.push(gridItem(x));
          }
        }
        // this decade's list ended with nothing new: the next decade takes the turn, in the same load
        if (!got.length && !mixed.length && src.exhausted) {
          ended = true;
          continue;
        }
        break;
      }
      // the other's titles among the rest, not labelled (AC-33): one after every few of the list's
      const items = [...got];
      mixed.forEach((m, i) => items.splice(Math.min(items.length, 1 + i * 3), 0, m));
      const moved = items.length > 0;
      for (const [k, v] of Object.entries(sources)) g.sources[k] = v;
      Object.assign(g, { items, shown, taps: new Set(), state: 'ok', decade, source: sourceKey(decade, language), exhausted: ended && !moved, turn: moved ? (turn + 1) % decades.length : turn });
    } catch {
      if (!live()) return;
      g.state = step === 'titles' ? 'down' : 'error';
    }
    this.render();
  }

  /** The keys among `items` the person already has a mark on (my_marks, 200 keys a call). */
  private async marked(items: { media: Media; id: number }[], t: { me: string; gen: number }): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < items.length; i += 200) {
      const keys = items.slice(i, i + 200).map((x) => ({ media: x.media, id: x.id }));
      const r = await this.d.backend!.rpc<{ me: string; marks: Mark[] }>('my_marks', { p_keys: keys });
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      for (const m of r.marks) out.add(keyOf(m));
    }
    return out;
  }

  private toggle(kind: Media, item: GridItem): void {
    const g = this.grid[kind];
    if (g.busy) return;
    const k = keyOf(item);
    if (g.taps.has(k)) g.taps.delete(k);
    else g.taps.add(k);
    this.render();
  }

  private async next(kind: Media): Promise<void> {
    const t = this.ticket();
    const g = this.grid[kind];
    if (!t || !this.d.backend || g.busy) return;
    if (!g.items.length) {
      void this.loadGrid(kind);
      return;
    }
    g.busy = true;
    g.message = '';
    this.render();
    const items = g.items.map((x) => ({ media: x.media, id: x.id, seen: g.taps.has(keyOf(x)), title: x.title }));
    try {
      const r = await this.d.backend.rpc('tap_marks', { p_me: t.me, p_items: items });
      if (!this.still(t)) return;
      g.busy = false;
      if (r.ok) {
        g.items = [];
        g.taps = new Set();
        g.state = 'idle';
        void this.loadGrid(kind);
        void this.loadCard(kind);
        return;
      }
      if (r.error === 'session_changed') {
        g.message = T.sessionChanged;
        void this.resync();
      } else g.message = r.error === 'too_many' ? T.tooMany : T.notSaved;
    } catch {
      if (!this.still(t)) return;
      g.busy = false;
      g.message = T.notSaved;
    }
    this.render();
  }

  // ---- the rating card ----------------------------------------------------------------------------------------------

  private async loadCard(kind: Media): Promise<void> {
    const t = this.ticket();
    const c = this.card[kind];
    if (!t || !this.d.backend) return;
    const version = c.version;
    if (c.state !== 'ok') c.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ me: string; items: QueueCard[]; waiting: number }>('next_to_rate', { p_media: kind, p_limit: 20 });
      if (!this.still(t) || c.version !== version) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      c.queue = r.items;
      c.waiting = r.waiting;
      c.state = 'ok';
      void this.loadKept(kind, t);
      void this.refreshStale(kind, c.queue);
    } catch {
      if (!this.still(t) || c.version !== version) return;
      if (c.state !== 'ok') c.state = 'error';
    }
    this.render();
  }

  private async press(kind: Media, rating: 1 | 2 | 3 | 4 | null): Promise<void> {
    const t = this.ticket();
    const c = this.card[kind];
    const current = c.queue[0];
    // only the card drawn on screen is rated: not a queue hidden under "Loading" (R2.2-1), nor a "Seen it?" question,
    // which has no rating buttons until it is answered (AC-50)
    if (!t || !this.d.backend || c.busy || c.state !== 'ok' || !current || current.question === 'seen_it') return;
    c.busy = true;
    c.message = '';
    c.version += 1;
    this.render();
    const item = { media: current.media, id: current.id, seen: true, rating, skipped: rating === null, title: null };
    try {
      const r = await this.d.backend.rpc('set_marks', { p_me: t.me, p_items: [item] });
      if (!this.still(t)) return;
      c.busy = false;
      if (r.ok) {
        c.undo.push(current);
        if (c.undo.length > 50) c.undo.shift();
        c.queue = c.queue.filter((x) => keyOf(x) !== keyOf(current));
        c.waiting = Math.max(0, c.waiting - 1);
        if (c.queue.length < 3) void this.loadCard(kind);
      } else if (r.error === 'session_changed') {
        c.message = T.sessionChanged;
        void this.resync();
      } else c.message = r.error === 'too_many' ? T.tooMany : T.notSaved;
    } catch {
      if (!this.still(t)) return;
      c.busy = false;
      c.message = T.notSaved;
    }
    this.render();
  }

  private async undo(kind: Media): Promise<void> {
    const t = this.ticket();
    const c = this.card[kind];
    const last = c.undo[c.undo.length - 1];
    if (!t || !this.d.backend || c.busy || c.state !== 'ok' || !last) return;
    c.busy = true;
    c.message = '';
    c.version += 1;
    this.render();
    try {
      // back to what it was before the press: seen, no rating, not "Can't remember"
      const r = await this.d.backend.rpc('set_marks', { p_me: t.me, p_items: [{ media: last.media, id: last.id, seen: true, rating: null, skipped: false, title: null }] });
      if (!this.still(t)) return;
      c.busy = false;
      if (r.ok) {
        c.undo.pop();
        c.queue = [last, ...c.queue.filter((x) => keyOf(x) !== keyOf(last))];
        c.waiting += 1;
      } else if (r.error === 'session_changed') {
        c.message = T.sessionChanged;
        void this.resync();
      } else c.message = T.notSaved;
    } catch {
      if (!this.still(t)) return;
      c.busy = false;
      c.message = T.notSaved;
    }
    this.render();
  }

  // ---- Both liked --------------------------------------------------------------------------------------------------------

  private async loadLiked(more: boolean): Promise<void> {
    const t = this.ticket();
    const l = this.liked;
    if (!t || !this.d.backend || l.busy) return;
    const filter = l.filter;
    l.busy = true;
    if (!more && l.state !== 'ok') l.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ me: string; items: LikedItem[]; more: boolean; partner: Partner | null }>('both_liked', { p_media: filter, p_offset: more ? l.items.length : 0, p_limit: 60, p_language: l.language });
      if (!this.still(t) || this.liked !== l || l.filter !== filter) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      // a page of "Show more" computed with another partner than the first page is not added to it: the list starts
      // again, after the status is read again
      if (more && !samePartner(l.partner, r.partner)) {
        const fresh = (this.liked = freshLiked(filter, l.language));
        fresh.state = 'loading';
        this.render();
        // R1.3-1: the status read that would read the list again failed: say so, with "Try again"
        if (!(await this.loadStatus(true)) && this.liked === fresh && (fresh.state as LikedState['state']) !== 'ok') {
          fresh.state = 'error';
          this.render();
        }
        return;
      }
      l.items = more ? [...l.items, ...r.items] : r.items;
      l.more = r.more;
      l.partner = r.partner;
      l.state = 'ok';
    } catch {
      if (!this.still(t) || this.liked !== l) return;
      l.state = 'error';
    }
    l.busy = false;
    if (l.state === 'ok' && samePartner(l.partner, this.status?.partner)) {
      l.rereads = 0;
      void this.refreshStale(null, l.items);
    }
    this.render();
    // the list and the status name different partners: one of them is older. Read the status again once, which reads
    // the list again after it (loadRoute); meanwhile the list is not drawn. If they still differ, or the status cannot
    // be read, the list says so with "Try again" (R1.3-1): the reads never go on without end.
    if (l.state === 'ok' && !samePartner(l.partner, this.status?.partner)) {
      if (l.rereads >= 1) {
        l.state = 'error';
        this.render();
        return;
      }
      l.rereads += 1;
      if (!(await this.loadStatus(true)) && this.liked === l && l.state === 'ok' && !samePartner(l.partner, this.status?.partner)) {
        l.state = 'error';
        this.render();
      }
    }
  }

  /** "Try again" on Both liked: the status first, then the list (R1.3-1). */
  private async retryLiked(): Promise<void> {
    const fresh = (this.liked = freshLiked(this.liked.filter, this.liked.language));
    fresh.state = 'loading';
    this.render();
    if (!(await this.loadStatus(true))) {
      if (this.liked === fresh) {
        fresh.state = 'error';
        this.render();
      }
      return;
    }
    if (this.liked === fresh && fresh.state === 'loading' && this.route === 'lists' && !fresh.busy) void this.loadLiked(false);
  }

  private setFilter(f: Media | null): void {
    this.liked = freshLiked(f, this.liked.language);
    void this.loadLiked(false);
  }

  private setLikedLanguage(language: string | null): void {
    this.liked = freshLiked(this.liked.filter, language);
    void this.loadLiked(false);
  }

  // ---- milestone 2: keys, "Keep to myself", Your ratings, sharing, my data, decades, stale titles ----------------

  /** AC-31: on the rating card, 4, 3, 2, 1, 0 and U press Loved, Liked, It was OK, Didn't like, Can't remember, Undo. */
  private onKey(e: KeyboardEvent): void {
    // a key held down presses once: its repeats are ignored (CR-19)
    if (this.route !== 'card' || !this.status?.member || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    const rating = ({ '4': 4, '3': 3, '2': 2, '1': 1 } as Record<string, 1 | 2 | 3 | 4>)[e.key];
    if (rating) void this.press(this.kind, rating);
    else if (e.key === '0') void this.press(this.kind, null);
    else if (e.key === 'u' || e.key === 'U') void this.undo(this.kind);
    else return;
    e.preventDefault();
  }

  /** Which of the card's titles the person keeps to themselves (AC-37). */
  private async loadKept(kind: Media, t: { me: string; gen: number }): Promise<void> {
    const c = this.card[kind];
    const keys = c.queue.map((x) => ({ media: x.media, id: x.id }));
    if (!keys.length || !this.d.backend) return;
    const n = (c.keptGen += 1);
    c.keptReading += 1;
    try {
      const r = await this.d.backend.rpc<{ me: string; marks: Mark[] }>('my_marks', { p_keys: keys });
      if (!this.still(t) || !r.ok || r.me !== t.me || c.keptGen !== n) return;
      // rebuilt from each answer, so a title turned back on elsewhere shows as not kept (R2.1-5)
      c.kept = new Set(r.marks.filter((m) => m.private).map(keyOf));
      this.render();
    } catch {
      // the control shows "Keep to myself" until it is known; pressing it still sets it
    } finally {
      c.keptReading -= 1;
    }
  }

  /** "Keep to myself" on one of the person's own titles (AC-37), from the card or from Your ratings. */
  private async setKept(item: { media: Media; id: number }, on: boolean, then: (ok: boolean) => void): Promise<void> {
    const t = this.ticket();
    const k = keyOf(item);
    if (!t || !this.d.backend) return;
    // one save per title at a time (CR-20): a change made while one runs is not sent, and the box is drawn again
    if (this.keeping.has(k)) {
      this.render();
      return;
    }
    // the map this save was put in: a change of person replaces it, so a late answer cannot end a save of the next
    // person's on the same title (F2-2)
    const keeping = this.keeping;
    keeping.set(k, on);
    this.render();
    try {
      const r = await this.d.backend.rpc('set_private', { p_me: t.me, p_media: item.media, p_id: item.id, p_private: on });
      if (!this.still(t)) return;
      if (!r.ok && r.error === 'session_changed') void this.resync();
      then(r.ok);
    } catch {
      if (this.still(t)) then(false);
    } finally {
      keeping.delete(k);
    }
    this.render();
  }

  /** "We watched this together" on one of the person's own seen titles (AC-49), from the card or from Your ratings. */
  private async setTogether(item: { media: Media; id: number }, on: boolean, then: (ok: boolean) => void): Promise<void> {
    const t = this.ticket();
    const k = keyOf(item);
    if (!t || !this.d.backend) return;
    // one save per title at a time, as "Keep to myself" (CR-20)
    if (this.pressing.has(k)) {
      this.render();
      return;
    }
    const pressing = this.pressing;
    pressing.set(k, on);
    this.render();
    try {
      const r = await this.d.backend.rpc('set_together', { p_me: t.me, p_media: item.media, p_id: item.id, p_on: on });
      if (!this.still(t)) return;
      if (!r.ok && r.error === 'session_changed') void this.resync();
      if (!r.ok && r.error === 'no_partner') void this.loadStatus(true);
      then(r.ok);
    } catch {
      if (this.still(t)) then(false);
    } finally {
      pressing.delete(k);
    }
    this.render();
  }

  private togetherOnCard(kind: Media, item: QueueCard, on: boolean): void {
    const c = this.card[kind];
    c.message = '';
    void this.setTogether(item, on, (ok) => {
      if (!ok) {
        c.message = T.notSaved;
        return;
      }
      item.together = on;
      // pressing it ends "Keep to myself" on that title (AC-49). A read of kept in flight may have been read before
      // the press, whether or not the card shows the title kept now: it is dropped and read again (R3.1-3)
      if (on) {
        const reading = c.keptReading > 0;
        c.keptGen += 1;
        c.kept.delete(keyOf(item));
        if (reading) void this.loadKept(kind, this.ticket()!);
      }
      this.ratingsFollow(item, on ? { together: true, private: false } : { together: false });
    });
  }

  /** A change saved on the card shows in a Your ratings already loaded in this page (R3.1-4). */
  private ratingsFollow(item: { media: Media; id: number }, over: Partial<Pick<RatingItem, 'private' | 'together'>>): void {
    // a read of Your ratings in flight was read before this save: the list starts again, so that answer is dropped
    // (loadRatings keeps an answer only for the list it began) and the next visit reads it anew (R3.1-4, round 2)
    if (this.ratings.busy) {
      const l = this.ratings;
      this.ratings = freshRatings({ media: l.media, rating: l.rating, language: l.language });
      // the person is on Your ratings now: nothing else would read it again, so read it here (F3-2)
      if (this.route === 'ratings') void this.loadRatings(false);
      return;
    }
    for (const x of this.ratings.items) if (keyOf(x) === keyOf(item)) Object.assign(x, over);
  }

  /** AC-50: "Yes" (seen: the five rating buttons follow) or "No" (not seen: the title leaves the queue). */
  private async answer(kind: Media, seen: boolean): Promise<void> {
    const t = this.ticket();
    const c = this.card[kind];
    const current = c.queue[0];
    if (!t || !this.d.backend || c.busy || c.state !== 'ok' || !current || current.question !== 'seen_it') return;
    c.busy = true;
    c.message = '';
    c.version += 1;
    this.render();
    try {
      const r = await this.d.backend.rpc('answer_together', { p_me: t.me, p_media: current.media, p_id: current.id, p_seen: seen });
      if (!this.still(t)) return;
      c.busy = false;
      if (r.ok) {
        if (seen) {
          current.question = null;
          c.waiting += 1;
        } else c.queue = c.queue.filter((x) => x !== current);
        if (c.queue.length < 3) void this.loadCard(kind);
      } else if (r.error === 'session_changed') {
        c.message = T.sessionChanged;
        void this.resync();
      } else if (r.error === 'bad_input') {
        // the question is no longer open (taken back, or the pair changed): the queue is read again
        void this.loadCard(kind);
      } else c.message = r.error === 'too_many' ? T.tooMany : T.notSaved;
    } catch {
      if (!this.still(t)) return;
      c.busy = false;
      c.message = T.notSaved;
    }
    this.render();
  }

  private keepOnCard(kind: Media, item: QueueCard, on: boolean): void {
    const c = this.card[kind];
    c.message = '';
    void this.setKept(item, on, (ok) => {
      if (ok) {
        // a read of kept still in flight may have been read before this save: it is dropped, and read again after
        // it, so the other titles it carried are not lost (R2.3-1)
        const reading = c.keptReading > 0;
        c.keptGen += 1;
        if (on) c.kept.add(keyOf(item));
        else c.kept.delete(keyOf(item));
        // "Keep to myself" takes back "We watched this together" (AC-49)
        if (on) (item as QueueCard).together = false;
        if (reading) void this.loadKept(kind, this.ticket()!);
        this.ratingsFollow(item, on ? { private: true, together: false } : { private: false });
      } else c.message = T.notSaved;
    });
  }

  private async loadRatings(more: boolean): Promise<void> {
    const t = this.ticket();
    const l = this.ratings;
    if (!t || !this.d.backend || l.busy) return;
    l.busy = true;
    if (!more && l.state !== 'ok') l.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ me: string; items: RatingItem[]; more: boolean }>('my_ratings', { p_media: l.media, p_rating: l.rating, p_language: l.language, p_offset: more ? l.items.length : 0, p_limit: 60 });
      if (!this.still(t) || this.ratings !== l) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      l.items = more ? [...l.items, ...r.items] : r.items;
      l.more = r.more;
      l.state = 'ok';
      void this.refreshStale(null, l.items);
    } catch {
      if (!this.still(t) || this.ratings !== l) return;
      l.state = 'error';
    }
    l.busy = false;
    this.render();
  }

  private setRatingsFilter(over: Partial<RatingsState>): void {
    const l = this.ratings;
    this.ratings = freshRatings({ media: l.media, rating: l.rating, language: l.language, ...over });
    void this.loadRatings(false);
  }

  /** A rating changed from Your ratings: set_marks, as the card does (rating null with skipped for "Can't remember"). */
  private async rateFromList(item: RatingItem, rating: 1 | 2 | 3 | 4 | null): Promise<void> {
    const t = this.ticket();
    const l = this.ratings;
    if (!t || !this.d.backend || l.busy) return;
    l.message = '';
    try {
      const r = await this.d.backend.rpc('set_marks', { p_me: t.me, p_items: [{ media: item.media, id: item.id, seen: true, rating, skipped: rating === null, title: null }] });
      if (!this.still(t)) return;
      if (r.ok) {
        item.rating = rating;
        item.skipped = rating === null;
        // a row that no longer matches the rating filter leaves the list, so "Show more" skips nothing (R2.1-6)
        if (l.rating !== null && (l.rating === 0 ? rating !== null : rating !== l.rating)) l.items = l.items.filter((x) => x !== item);
        this.cardChanged(item);
      } else if (r.error === 'session_changed') {
        l.message = T.sessionChanged;
        void this.resync();
      } else l.message = T.notSaved;
    } catch {
      if (this.still(t)) l.message = T.notSaved;
    }
    this.render();
  }

  private async removeFromList(item: RatingItem): Promise<void> {
    const t = this.ticket();
    const l = this.ratings;
    if (!t || !this.d.backend) return;
    l.message = '';
    try {
      const r = await this.d.backend.rpc('unset_marks', { p_me: t.me, p_keys: [{ media: item.media, id: item.id }] });
      if (!this.still(t)) return;
      if (r.ok) {
        l.items = l.items.filter((x) => keyOf(x) !== keyOf(item));
        this.cardChanged(item);
      } else if (r.error === 'session_changed') {
        l.message = T.sessionChanged;
        void this.resync();
      } else l.message = T.notSaved;
    } catch {
      if (this.still(t)) l.message = T.notSaved;
    }
    this.render();
  }

  /**
   * A mark changed in Your ratings: the card of that kind is read again when it is next shown, so it does not keep
   * offering a title rated or removed there, or show "Keep to myself" as it was (R2.1-5). Its queue and kept set are
   * emptied, a read running is dropped, and Undo no longer reaches back to that title (it would clear what was just
   * set there). If that card is on screen, it is read again now (R2.2-1).
   */
  private cardChanged(item: { media: Media; id: number }): void {
    const c = this.card[item.media];
    c.version += 1;
    c.keptGen += 1;
    // nothing of the old queue stays for a key or a button to act on (R2.2-1)
    Object.assign(c, { state: 'idle', queue: [], kept: new Set(), message: '' });
    c.undo = c.undo.filter((x) => keyOf(x) !== keyOf(item));
    // the card on screen (the answer landed after the person went back to it) is read again at once
    if ((this.route === 'card' || this.route === 'rate') && this.kind === item.media) void this.loadCard(item.media);
  }

  /**
   * AC-32 and AC-62: the person's own sharing switches, "Put each other's titles first" and "Share my Loved list". The
   * call carries the key of the partner the page names (D-116): if the pair changed since, a switch turned on is
   * refused with partner_changed, the page says so and reads the status again, so it never switches sharing on for
   * someone its text did not name (D-56).
   */
  private async setSharing(which: 'titles' | 'loved', on: boolean): Promise<void> {
    const t = this.ticket();
    if (!t || !this.d.backend || this.shareBusy || !this.status) return;
    this.shareBusy = true;
    this.pair.message = '';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ share: Status['share'] }>('set_sharing', {
        p_me: t.me, p_titles: which === 'titles' ? on : null, p_loved: which === 'loved' ? on : null, p_partner: this.status.partner?.key ?? null,
      });
      if (!this.still(t)) return;
      if (r.ok && this.status) {
        this.status.share = r.share;
        if (which === 'loved') this.show = freshShow(this.show.filter);
        // the grid mixes the other's titles only while both have it on: the next screen follows the switch
        // (a load already running is dropped, so it cannot bring back titles tapped meanwhile: R2.1-7)
        else for (const k of ['movie', 'tv'] as Media[]) {
          const g = this.grid[k];
          if (g.items.length) continue;
          g.gen += 1;
          g.state = 'idle';
        }
      } else if (!r.ok && r.error === 'partner_changed') {
        this.pair.message = T.partnerChanged;
        void this.loadStatus(true);
      } else if (!r.ok && r.error === 'session_changed') {
        this.pair.message = T.sessionChanged;
        void this.resync();
      } else this.pair.message = T.pairError;
    } catch {
      if (this.still(t)) this.pair.message = T.pairError;
    }
    this.shareBusy = false;
    this.render();
  }

  /** AC-35: "Download my data": the export as a JSON file. */
  private async downloadMyData(): Promise<void> {
    const t = this.ticket();
    if (!t || !this.d.backend) return;
    this.data.message = '';
    try {
      const r = await this.d.backend.rpc<Record<string, unknown> & { me: string }>('export_my_data');
      if (!this.still(t)) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      const { ok: _ok, ...file } = r;
      const text = JSON.stringify(file, null, 2);
      (this.d.download ?? ((name: string, body: string) => saveFile(this.d.win, name, body)))('movie-recommender-my-data.json', text);
    } catch {
      if (this.still(t)) this.data.message = T.downloadError;
    }
    this.render();
  }

  /** AC-16: "Delete my data", after the word DELETE. */
  private async deleteMyData(): Promise<void> {
    const t = this.ticket();
    const dt = this.data;
    if (!t || !this.d.backend || dt.busy) return;
    if (dt.typed.trim() !== 'DELETE') {
      dt.message = T.typeDelete;
      this.render();
      return;
    }
    dt.busy = true;
    dt.message = '';
    this.render();
    try {
      const r = await this.d.backend.rpc('delete_my_data', { p_me: t.me, p_confirm: 'DELETE' });
      if (!this.still(t)) return;
      dt.busy = false;
      if (r.ok) {
        this.data = { confirm: false, typed: '', busy: false, message: T.dataDeleted };
        this.clearShared();
        this.grid = { movie: freshGrid(), tv: freshGrid() };
        this.card = { movie: freshCard(), tv: freshCard() };
        this.ratings = freshRatings();
        this.status = null;
        this.route = 'home';
        await this.loadStatus();
        return;
      }
      if (r.error === 'session_changed') {
        dt.message = T.sessionChanged;
        void this.resync();
      } else dt.message = T.pairError;
    } catch {
      if (!this.still(t)) return;
      dt.busy = false;
      dt.message = T.pairError;
    }
    this.render();
  }

  /** AC-27: a decade on or off (at least one stays on); remembered in this browser. */
  private toggleDecade(d: Decade): void {
    const on = this.decades.includes(d);
    if (on && this.decades.length === 1) return;
    this.decades = DECADES.filter((x) => (x === d ? !on : this.decades.includes(x)));
    try {
      this.d.storage?.setItem(DECADES_KEY, JSON.stringify(this.decades));
    } catch {
      // kept for this page only
    }
    this.newScreens();
  }

  /** AC-28: the grid's language filter. */
  private setLanguage(language: string | null): void {
    this.language = language && isGridLanguage(language) ? language : null;
    this.newScreens();
  }

  /**
   * The grid's screens start again (after a change of decades or language). The screen shown goes back to the front
   * of its list, so none of its titles is skipped; the other's mixed-in titles may be mixed in again. A load still
   * running is dropped when it lands, and a new one starts for the new choice (AC-27, AC-28).
   */
  private newScreens(): void {
    for (const k of ['movie', 'tv'] as Media[]) {
      const g = this.grid[k];
      g.gen += 1;
      if (g.busy) {
        // the screen is being saved (Next): its titles are marked, not put back; Next then loads the new choice
        Object.assign(g, { turn: 0, exhausted: false });
        continue;
      }
      const src = g.sources[g.source];
      if (src) src.buffer.unshift(...g.items.filter((x) => x.title));
      // none of the screen's titles counts as shown any more: whichever list is picked may show them (R2.2-4)
      for (const x of g.items) g.shown.delete(keyOf(x));
      Object.assign(g, { items: [], taps: new Set(), state: 'idle', message: '', turn: 0, exhausted: false });
    }
    this.render();
    this.loadRoute();
  }

  /**
   * AC-36: a title whose listing fields were blanked (or are old) is fetched again when a page shows it: every stale
   * card shown, in calls of at most 20 ids of a kind to /api/details, each followed by save_titles, then the cards
   * are filled in (R2.1-3). Each key at most once per page load; a failure leaves its cards as they are (the name
   * stays "not stored yet") and the next chunk is still tried.
   */
  private async refreshStale(only: Media | null, cards: Card[]): Promise<void> {
    const t = this.ticket();
    if (!t || !this.d.backend) return;
    for (const kind of (only ? [only] : ['movie', 'tv']) as Media[]) {
      const ids = [...new Set(cards.filter((c) => c.media === kind && c.stale && !this.refreshed.has(keyOf(c))).map((c) => c.id))];
      for (const id of ids) this.refreshed.add(`${kind}:${id}`);
      for (let i = 0; i < ids.length; i += MAX_DETAIL_IDS) {
        try {
          const got = (await this.d.backend.details(kind, ids.slice(i, i + MAX_DETAIL_IDS))).items;
          if (!this.still(t)) return;
          if (!got.length) continue;
          const r = await this.d.backend.rpc('save_titles', { p_me: t.me, p_items: got.map(saveItem) });
          if (!this.still(t)) return;
          if (!r.ok) continue;
          const byKey = new Map(got.map((x) => [keyOf(x), x]));
          for (const c of cards) {
            const x = byKey.get(keyOf(c));
            if (x) Object.assign(c, { name: x.name, year: x.year, poster: x.poster, language: x.language, stale: false });
          }
          this.render();
        } catch {
          // film information not available: these cards stay as they are
        }
      }
    }
  }

  // ---- milestone 4: New for both ---------------------------------------------------------------------------------

  /**
   * AC-52: the completion of the person's own rated titles' details at the first status read of a page load (New for
   * both runs it again at each opening, R4.1-2). True when every fetch worked.
   */
  private ownDetails(): Promise<boolean> {
    const run = this.ownRun ?? (this.ownRun = this.completeDetails());
    return run;
  }

  /**
   * missing_details, then /api/details and save_titles for those titles, in rounds of 40, until none is missing (AC-52:
   * every rated title, the whole backlog included). A title TMDB no longer knows, or answers with no usable title, is
   * recorded as checked (R4.1-3, D-108). A title missing_details gives again after it was tried in this run could not be
   * fetched or saved: it is passed over from then on (p_skip, at most MAX_SKIP, D-110), so failures at the head do not
   * hide the older titles. A fetching round is idle when every /api/details call in it failed as a whole (R4.3-1): since
   * D-109 that is TMDB down or refusing, or every title of each call failing. After OWN_IDLE_ROUNDS idle rounds in a
   * row the run asks once whether the function reaches TMDB at all (/api/health): if not, it stops (a TMDB that is down
   * costs 4 /api/details calls); if it does, the titles fail one by one, and the run goes on to the older ones, bounded
   * by MAX_SKIP and OWN_DETAIL_ROUNDS. True only when missing_details finally answers with no title and nothing was passed over: false while any of the
   * person's own rated titles is still without details, which shows "Some titles could not be checked" (AC-61).
   */
  private async completeDetails(): Promise<boolean> {
    const t = this.ticket();
    if (!t || !this.d.backend) return false;
    const tried = new Set<string>();
    const skip: { media: Media; id: number }[] = [];
    let idle = 0;
    let tmdbUp = false;
    for (let round = 0; ; round++) {
      let r;
      try {
        r = await this.d.backend.rpc<{ me: string; items: { media: Media; id: number }[] }>('missing_details', { p_skip: skip });
      } catch {
        return false;
      }
      if (!this.still(t) || !r.ok || r.me !== t.me) return false;
      if (!r.items.length) return skip.length === 0;
      if (round >= OWN_DETAIL_ROUNDS) return false;
      const again = r.items.filter((x) => tried.has(keyOf(x)));
      if (skip.length + again.length > MAX_SKIP) return false;
      skip.push(...again.map((x) => ({ media: x.media, id: x.id })));
      const fresh = r.items.filter((x) => !tried.has(keyOf(x)));
      if (!fresh.length) continue;
      for (const x of fresh) tried.add(keyOf(x));
      const got = await this.fetchDetails(fresh, t);
      if (!got) return false;
      idle = got.calls > 0 && got.whole === got.calls ? idle + 1 : 0;
      if (idle >= OWN_IDLE_ROUNDS && !tmdbUp) {
        // TMDB down, or these titles failing one by one? Asked once a run (R4.3-1)
        tmdbUp = await this.d.backend.tmdbUp();
        if (!tmdbUp || !this.still(t)) return false;
      }
    }
  }

  /**
   * Fetches the listing fields and details of the titles given (20 ids a call to /api/details) and saves them
   * (save_titles, 20 a call). Returns how many were saved, whether a fetch or a save failed, how many /api/details calls
   * it made and how many of them failed as a whole (no answer: R4.3-1); null when the person changed meanwhile.
   */
  private async fetchDetails(keys: { media: Media; id: number }[], t: { me: string; gen: number }): Promise<{ saved: number; failed: boolean; calls: number; whole: number } | null> {
    let saved = 0;
    let failed = false;
    let calls = 0;
    let whole = 0;
    for (const kind of ['movie', 'tv'] as Media[]) {
      const ids = keys.filter((k) => k.media === kind).map((k) => k.id);
      for (let i = 0; i < ids.length; i += MAX_DETAIL_IDS) {
        const asked = ids.slice(i, i + MAX_DETAIL_IDS);
        calls += 1;
        let got;
        try {
          got = await this.d.backend!.details(kind, asked);
        } catch {
          if (!this.still(t)) return null;
          failed = true;
          whole += 1;
          continue;
        }
        try {
          if (!this.still(t)) return null;
          // a title TMDB no longer knows is checked, not failed: it is recorded so that it is not asked again (R4.1-3)
          if (got.items.length + got.gone.length < asked.length) failed = true;
          const items = [...got.items.map(saveItem), ...got.gone.map((id) => ({ media: kind, id, gone: true }))];
          if (!items.length) continue;
          const r = await this.d.backend!.rpc<{ saved: number }>('save_titles', { p_me: t.me, p_items: items });
          if (!this.still(t)) return null;
          if (r.ok) saved += r.saved;
          else {
            failed = true;
            if (r.error === 'session_changed') void this.resync();
          }
        } catch {
          if (!this.still(t)) return null;
          failed = true;
        }
      }
    }
    return { saved, failed, calls, whole };
  }

  /**
   * Screen 13, "New for both" for the kind shown (AC-52 to AC-61). It says what it is doing at each step: the person's
   * own titles' details; whether both have rated enough; then, once a visit per kind, TMDB's 500 most-voted titles
   * stored as well known and the details of at most 100 candidates; then the list. A fetch that fails leaves the
   * list ranked on what is stored, with "Some titles could not be checked".
   */
  private async loadNew(): Promise<void> {
    const t = this.ticket();
    const n = this.news;
    if (!t || !this.d.backend || n.state === 'working') return;
    const kind = n.kind;
    const still = () => this.still(t) && this.news === n;
    n.state = 'working';
    n.step = T.newChecking;
    this.render();
    // the person's own titles are completed again at each opening (R4.1-2): titles rated since the last run have no
    // details yet; when nothing is missing this costs one missing_details call
    if (this.ownRun) await this.ownRun;
    if (!still()) return;
    this.ownRun = this.completeDetails();
    const ownOk = await this.ownRun;
    if (!still()) return;
    n.partial = !ownOk;
    try {
      n.step = T.newAsking;
      this.render();
      let r = await this.d.backend.rpc<NewAnswer>('new_for_both', { p_media: kind });
      if (!still()) return;
      if (r.ok && r.ready && !this.prepared.has(kind)) {
        const ok = await this.prepare(kind, n, t);
        if (ok === null || !still()) return;
        this.prepared.set(kind, ok);
        n.step = T.newRanking;
        this.render();
        r = await this.d.backend.rpc<NewAnswer>('new_for_both', { p_media: kind });
        if (!still()) return;
      }
      if (!r.ok) {
        if (r.error === 'no_partner') {
          n.state = 'alone';
          // the pair changed elsewhere: the status is read again (once: with no partner, loadRoute does not ask again)
          if (this.status?.partner) void this.loadStatus(true);
        } else n.state = 'error';
      } else if (r.me !== t.me) n.state = 'error';
      else {
        n.answer = r;
        if (this.prepared.get(kind) === false) n.partial = true;
        n.state = 'ok';
      }
    } catch {
      if (!still()) return;
      n.state = 'error';
    }
    this.render();
  }

  /** AC-52: TMDB's 500 most-voted titles of the kind stored as well known, then the details of at most 100 candidates.
   * True when every fetch worked; null when the person or the screen changed meanwhile. */
  private async prepare(kind: Media, n: NewState, t: { me: string; gen: number }): Promise<boolean | null> {
    const backend = this.d.backend!;
    const still = () => this.still(t) && this.news === n;
    let ok = true;
    n.step = T.newWellKnown;
    this.render();
    let ended = false;
    for (let first = 1; first <= TOP_PAGES && !ended; first += TOP_PARALLEL) {
      const numbers = Array.from({ length: Math.min(TOP_PARALLEL, TOP_PAGES - first + 1) }, (_, i) => first + i);
      const pages = await Promise.all(numbers.map(async (page) => {
        try {
          return await backend.topTitles(kind, page);
        } catch {
          ok = false;
          return null;
        }
      }));
      if (!still()) return null;
      for (const pg of pages) {
        if (!pg) continue;
        if (!pg.more) ended = true;
        if (!pg.items.length) continue;
        try {
          const r = await backend.rpc('save_titles', { p_me: t.me, p_items: pg.items.map((x) => ({ media: x.media, id: x.id, title: x, well_known: true })) });
          if (!still()) return null;
          if (!r.ok) ok = false;
        } catch {
          if (!still()) return null;
          ok = false;
        }
      }
    }
    n.step = T.newSeeds;
    this.render();
    let missing: number[] = [];
    try {
      const s = await backend.rpc<{ me: string; ids: number[]; missing: number[] }>('my_seeds', { p_media: kind });
      if (!still()) return null;
      if (s.ok && s.me === t.me) missing = s.missing.slice(0, CANDIDATE_DETAILS);
      else ok = false;
    } catch {
      if (!still()) return null;
      ok = false;
    }
    if (missing.length) {
      n.step = newDetails(missing.length);
      this.render();
      const got = await this.fetchDetails(missing.map((id) => ({ media: kind, id })), t);
      if (!got || !still()) return null;
      if (got.failed) ok = false;
    }
    return ok;
  }

  private setNewKind(kind: Media): void {
    if (this.news.kind === kind && this.news.state !== 'error') return;
    this.news = freshNew(kind);
    void this.loadNew();
  }

  /** AC-56: "Test my suggestions": the person's own numbers for the kind shown. */
  private async testMine(): Promise<void> {
    const t = this.ticket();
    const n = this.news;
    if (!t || !this.d.backend || n.test.state === 'loading') return;
    n.test = { state: 'loading', result: null };
    this.render();
    try {
      const r = await this.d.backend.rpc<TestResult>('test_suggestions', { p_media: n.kind });
      if (!this.still(t) || this.news !== n) return;
      n.test = r.ok && r.me === t.me ? { state: 'ok', result: r } : { state: 'error', result: null };
    } catch {
      if (!this.still(t) || this.news !== n) return;
      n.test = { state: 'error', result: null };
    }
    this.render();
  }

  // ---- milestone 5: Show each other, We disagree, Want to see and Not for me -------------------------------------

  /**
   * Screen 13, "Show each other" (AC-62 to AC-64, AC-67): "Show me" and "Show <name>" from one show_lists call; "Show
   * more" asks the next 60 of both with one offset. As Both liked, the lists are drawn only while the partner they
   * were computed with is the one the status names; a difference reads the status once (R1.2-1, R1.3-1).
   */
  private async loadShow(more: boolean): Promise<void> {
    const t = this.ticket();
    const v = this.show;
    if (!t || !this.d.backend || v.busy) return;
    const filter = v.filter;
    const wasAlone = v.state === 'alone';
    v.busy = true;
    if (!more && v.state !== 'ok') v.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<ShowAnswer>('show_lists', { p_media: filter, p_offset: more ? nextShowOffset(v) : 0, p_limit: 60 });
      if (!this.still(t) || this.show !== v) return;
      if (!r.ok) {
        if (r.error !== 'no_partner') throw new BackendError('server');
        v.state = 'alone';
        v.busy = false;
        this.render();
        // the pair changed elsewhere: the status is read again, once (with no partner, loadRoute does not ask again;
        // a second no_partner in a row does not read it again, so the two can never loop)
        if (this.status?.partner && !wasAlone) void this.loadStatus(true);
        return;
      }
      if (r.me !== t.me) throw new BackendError('server');
      // a page of "Show more" computed with another partner than the first is not added to it: the lists start again
      if (more && !samePartner(v.partner, r.partner)) {
        const fresh = (this.show = freshShow(filter));
        fresh.state = 'loading';
        this.render();
        if (!(await this.loadStatus(true)) && this.show === fresh && (fresh.state as ShowState['state']) !== 'ok') {
          fresh.state = 'error';
          this.render();
        }
        return;
      }
      Object.assign(v, {
        on: r.on,
        forMe: more ? appendNew(v.forMe, r.for_me) : r.for_me,
        forThem: more ? appendNew(v.forThem, r.for_them) : r.for_them,
        moreForMe: r.more_for_me,
        moreForThem: r.more_for_them,
        partner: r.partner,
        state: 'ok',
      });
    } catch {
      if (!this.still(t) || this.show !== v) return;
      v.state = 'error';
    }
    v.busy = false;
    this.render();
    if (await this.followPartner(() => this.show, v)) void this.refreshStale(null, [...v.forMe, ...v.forThem]);
  }

  /** Screen 13, "We disagree" (AC-65, AC-67), read as Both liked is. */
  private async loadDisagree(more: boolean): Promise<void> {
    const t = this.ticket();
    const v = this.disagree;
    if (!t || !this.d.backend || v.busy) return;
    const filter = v.filter;
    v.busy = true;
    if (!more && v.state !== 'ok') v.state = 'loading';
    this.render();
    try {
      const r = await this.d.backend.rpc<{ me: string; items: DisagreeItem[]; more: boolean; partner: Partner | null }>('disagreements', { p_media: filter, p_offset: more ? v.items.length : 0, p_limit: 60 });
      if (!this.still(t) || this.disagree !== v) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      if (more && !samePartner(v.partner, r.partner)) {
        const fresh = (this.disagree = freshDisagree(filter));
        fresh.state = 'loading';
        this.render();
        if (!(await this.loadStatus(true)) && this.disagree === fresh && (fresh.state as DisagreeState['state']) !== 'ok') {
          fresh.state = 'error';
          this.render();
        }
        return;
      }
      Object.assign(v, { items: more ? [...v.items, ...r.items] : r.items, more: r.more, partner: r.partner, state: 'ok' });
    } catch {
      if (!this.still(t) || this.disagree !== v) return;
      v.state = 'error';
    }
    v.busy = false;
    this.render();
    if (await this.followPartner(() => this.disagree, v)) void this.refreshStale(null, v.items);
  }

  /**
   * After a list's answer: true when the list names the partner the status names (it is drawn). Otherwise one of the
   * two is older: the status is read again once, which reads the list again after it (loadRoute); if they still
   * differ, or the status cannot be read, the list says so with "Try again", so the reads never go on without end
   * (R1.3-1, as Both liked).
   */
  private async followPartner<V extends { state: string; partner: Partner | null; rereads: number }>(now: () => V, v: V): Promise<boolean> {
    if (v.state !== 'ok') return false;
    if (samePartner(v.partner, this.status?.partner)) {
      v.rereads = 0;
      return true;
    }
    if (v.rereads >= 1) {
      v.state = 'error';
      this.render();
      return false;
    }
    v.rereads += 1;
    if (!(await this.loadStatus(true)) && now() === v && v.state === 'ok' && !samePartner(v.partner, this.status?.partner)) {
      v.state = 'error';
      this.render();
    }
    return false;
  }

  /** "Try again" on Show each other or We disagree: the status first, then the list. */
  private async retryList(which: 'show' | 'disagree'): Promise<void> {
    const fresh = which === 'show' ? (this.show = freshShow(this.show.filter)) : (this.disagree = freshDisagree(this.disagree.filter));
    fresh.state = 'loading';
    this.render();
    const still = () => (which === 'show' ? this.show : this.disagree) === fresh;
    if (!(await this.loadStatus(true))) {
      if (still()) {
        fresh.state = 'error';
        this.render();
      }
      return;
    }
    if (still() && fresh.state === 'loading' && !fresh.busy && this.route === which) void (which === 'show' ? this.loadShow(false) : this.loadDisagree(false));
  }

  /**
   * AC-66: "Want to see" or "Not for me" on a suggested or shown title, or either taken back (null). While it is being
   * saved its buttons show the value being saved and a press does nothing; once saved, every list of this page that
   * shows the title shows it. "Not for me" leaves the title on screen, marked, so it can be taken back; the next read
   * of the list leaves it out.
   */
  private async setIntent(item: { media: Media; id: number }, value: Intent): Promise<void> {
    const t = this.ticket();
    const k = keyOf(item);
    if (!t || !this.d.backend || this.intending.has(k) || this.seeing.has(k)) return;
    const saving = this.intending;
    saving.set(k, value);
    this.intentMessage = '';
    this.render();
    try {
      const r = await this.d.backend.rpc('set_intent', { p_me: t.me, p_media: item.media, p_id: item.id, p_intent: value, p_title: null });
      if (!this.still(t) || saving !== this.intending) return;
      if (r.ok) {
        for (const x of [...(this.news.answer?.items ?? []), ...this.show.forMe])
          if (keyOf(x) === k) Object.assign(x, { intent: value, want: value === 'want' });
      } else if (r.error === 'session_changed') {
        this.intentMessage = T.sessionChanged;
        void this.resync();
      } else this.intentMessage = r.error === 'too_many' ? T.tooMany : T.notSaved;
    } catch {
      if (!this.still(t) || saving !== this.intending) return;
      this.intentMessage = T.notSaved;
    } finally {
      saving.delete(k);
    }
    this.render();
  }

  /**
   * CR-44: "Seen it" on a suggested or shown title marks it seen through tap_marks (which keeps every other field of a
   * mark, its "Want to see" included), so it waits in the rating queue of its kind as any seen title does. The card
   * says so, with "Rate it"; the next read of the list leaves the title out. The card's queue and Your ratings are read
   * again when next shown.
   */
  private async markSeen(item: { media: Media; id: number }): Promise<void> {
    const t = this.ticket();
    const k = keyOf(item);
    if (!t || !this.d.backend || this.intending.has(k) || this.seeing.has(k)) return;
    const seeing = this.seeing;
    seeing.add(k);
    this.intentMessage = '';
    this.render();
    try {
      const r = await this.d.backend.rpc('tap_marks', { p_me: t.me, p_items: [{ media: item.media, id: item.id, seen: true, title: null }] });
      if (!this.still(t) || seeing !== this.seeing) return;
      if (r.ok) {
        for (const x of [...(this.news.answer?.items ?? []), ...this.show.forMe]) if (keyOf(x) === k) x.seen = true;
        this.cardChanged(item);
        const l = this.ratings;
        this.ratings = freshRatings({ media: l.media, rating: l.rating, language: l.language });
      } else if (r.error === 'session_changed') {
        this.intentMessage = T.sessionChanged;
        void this.resync();
      } else this.intentMessage = r.error === 'too_many' ? T.tooMany : T.notSaved;
    } catch {
      if (!this.still(t) || seeing !== this.seeing) return;
      this.intentMessage = T.notSaved;
    } finally {
      seeing.delete(k);
    }
    this.render();
  }

  // ---- drawing ----------------------------------------------------------------------------------------------------------

  render(): void {
    const doc = this.d.win.document;
    const active = doc.activeElement as HTMLElement | null;
    const focusKey = active && this.main.contains(active) ? active.dataset.key : undefined;
    this.nav.replaceChildren(...this.navItems());
    this.nav.hidden = !this.status?.member;
    this.main.replaceChildren(...this.screen().filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
    if (focusKey) [...this.main.querySelectorAll<HTMLElement>("[data-key]")].find((el) => el.dataset.key === focusKey)?.focus();
  }

  private navItems(): Node[] {
    if (!this.status?.member) return [];
    const link = (r: Route, label: string) => {
      const current = this.route === r || (r === 'rate' && this.route === 'card') || (r === 'lists' && LIST_ROUTES.includes(this.route));
      return h('a', { href: `#/${r}`, class: 'nav-link', 'aria-current': current ? 'page' : null }, label);
    };
    return [link('rate', 'Rate'), link('lists', 'Lists'), link('import', 'Import'), link('pair', 'Pair'), link('about', 'About')];
  }

  private screen(): Child[] {
    if (this.route === 'about') return [aboutPage(), this.person && !this.status?.member ? h('p', {}, h('a', { href: '#/' }, 'Back')) : null];
    if (this.authFailed) return [h('p', { role: 'alert', class: 'error' }, T.authError)];
    if (this.person === undefined) return [h('p', { class: 'muted', role: 'status' }, T.loading)];
    if (!this.person) return this.signedOut();
    if (this.statusState === 'error') return [h('p', { role: 'alert', class: 'error' }, T.statusError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-status', onclick: () => void this.loadStatus() }, T.tryAgain)];
    if (!this.status) return [h('p', { class: 'muted', role: 'status' }, T.loading)];
    if (!this.status.member) return this.notMember();
    if (this.route === 'lists') return this.likedScreen();
    if (this.route === 'ratings') return this.ratingsScreen();
    if (this.route === 'new') return this.newScreen();
    if (this.route === 'show') return this.showScreen();
    if (this.route === 'disagree') return this.disagreeScreen();
    if (this.route === 'import') return this.imp.view();
    if (this.route === 'pair') return this.pairScreen();
    return this.rateScreen();
  }

  private aboutLink(): HTMLElement {
    return h('p', { class: 'small' }, h('a', { href: '#/about' }, 'About and privacy'));
  }

  private signedOut(): Child[] {
    return [
      h('section', { class: 'hero', 'aria-labelledby': 'hero-h' },
        h('h1', { id: 'hero-h' }, 'What have you both liked?'),
        h('p', { class: 'lead' }, PROMISE),
        this.invite.code ? h('p', { class: 'notice', role: 'status' }, T.haveInvitation) : null,
        h('p', {}, 'Sign in at the top right with "Sign in with Google" or "Email code".'),
        sampleStubs(),
      ),
      this.aboutLink(),
    ];
  }

  private notMember(): Child[] {
    const s = this.status!;
    const out: Child[] = [];
    if (this.invite.code || this.invite.state === 'invalid') out.push(this.acceptBlock());
    if (!this.invite.code) {
      out.push(h('section', { class: 'panel', 'aria-labelledby': 'private-h' },
        h('h1', { id: 'private-h' }, T.privateHeading),
        h('p', {}, T.privateText),
        h('form', { class: 'code-form', onsubmit: (e: Event) => { e.preventDefault(); this.useTypedCode(); } },
          h('label', { for: 'invite-code' }, 'Invitation code'),
          h('input', { id: 'invite-code', 'data-key': 'invite-code', type: 'text', autocomplete: 'off', spellcheck: 'false', value: this.typedCode, oninput: (e: Event) => { this.typedCode = (e.target as HTMLInputElement).value; }, 'aria-describedby': this.typedMessage ? 'code-msg' : null }),
          h('button', { type: 'submit', class: 'button', 'data-key': 'use-code' }, 'Use code'),
          this.typedMessage ? h('p', { id: 'code-msg', class: 'error', role: 'alert' }, this.typedMessage) : null),
        s.admin ? h('div', { class: 'start' },
          h('p', {}, 'You are a HintWise admin, so you can start the pair and invite the other person.'),
          h('button', { type: 'button', class: 'button primary', 'data-key': 'start', 'aria-disabled': this.pair.busy ? 'true' : null, onclick: () => void this.pairAction('start_group') }, this.pair.busy ? 'Starting' : T.startPair),
          this.pair.message ? h('p', { class: 'error', role: 'alert' }, this.pair.message) : null) : null,
        h('button', { type: 'button', class: 'button quiet', 'data-key': 'signout', onclick: () => void this.signOutHere() }, 'Sign out'),
      ));
    }
    // AC-16: a person no longer in a pair who has marks keeps them, and may delete or download them
    if (s.has_marks) out.push(h('section', { class: 'panel', 'aria-labelledby': 'kept-h' }, h('h2', { id: 'kept-h' }, T.notInPair), ...this.dataControls()));
    else if (this.data.message) out.push(h('p', { role: 'status' }, this.data.message));
    out.push(this.aboutLink());
    return out;
  }

  /** "Download my data" and "Delete my data" (AC-35, AC-16), on Pair and on the private screen. */
  private dataControls(): Child[] {
    const dt = this.data;
    const out: Child[] = [
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'button', 'data-key': 'download', onclick: () => void this.downloadMyData() }, T.downloadData),
        dt.confirm ? null : h('button', { type: 'button', class: 'button quiet', 'data-key': 'delete-data', onclick: () => { dt.confirm = true; dt.message = ''; this.render(); } }, T.deleteData)),
    ];
    if (dt.confirm) {
      out.push(h('form', { class: 'panel danger-zone', 'aria-labelledby': 'delete-h', onsubmit: (e: Event) => { e.preventDefault(); void this.deleteMyData(); } },
        h('h3', { id: 'delete-h' }, T.deleteData),
        h('p', {}, T.deleteExplain),
        h('label', { for: 'delete-word' }, 'Type DELETE to delete your data'),
        h('input', { id: 'delete-word', 'data-key': 'delete-word', type: 'text', autocomplete: 'off', spellcheck: 'false', value: dt.typed, oninput: (e: Event) => { dt.typed = (e.target as HTMLInputElement).value; } }),
        h('div', { class: 'row' },
          h('button', { type: 'submit', class: 'button danger', 'data-key': 'delete-confirm', 'aria-disabled': dt.busy ? 'true' : null }, dt.busy ? 'Deleting' : T.deleteData),
          h('button', { type: 'button', class: 'button quiet', 'data-key': 'delete-cancel', onclick: () => { this.data = { confirm: false, typed: '', busy: false, message: '' }; this.render(); } }, 'Cancel'))));
    }
    if (dt.message) out.push(h('p', { class: dt.message === T.dataDeleted ? '' : 'error', role: dt.message === T.dataDeleted ? 'status' : 'alert' }, dt.message));
    return out;
  }

  private acceptBlock(): HTMLElement {
    const i = this.invite;
    if (i.state === 'invalid') return h('section', { class: 'panel' }, h('p', { class: 'error', role: 'alert' }, T.invalidCode));
    if (i.state === 'loading' || i.state === 'idle') return h('section', { class: 'panel' }, h('p', { class: 'muted', role: 'status' }, T.checkingInvitation));
    if (i.state === 'error') return h('section', { class: 'panel' }, h('p', { class: 'error', role: 'alert' }, T.pairError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-invite', onclick: () => void this.previewInvite() }, T.tryAgain));
    return h('section', { class: 'panel accept', 'aria-labelledby': 'accept-h' },
      h('h1', { id: 'accept-h' }, `${i.name} invites you`),
      ...acceptText(i.name).map((p) => h('p', {}, p)),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'button primary', 'data-key': 'accept', 'aria-disabled': i.busy ? 'true' : null, onclick: () => void this.acceptInvite() }, i.busy ? 'Accepting' : 'Accept'),
        h('button', { type: 'button', class: 'button quiet', 'data-key': 'decline', onclick: () => this.declineInvite() }, 'No thanks')),
      i.message ? h('p', { class: 'error', role: 'alert' }, i.message) : null,
    );
  }

  private pairScreen(): Child[] {
    const s = this.status!;
    const p = this.pair;
    const name = s.partner?.name;
    const out: Child[] = [h('h1', {}, 'Your pair')];
    if (name) out.push(h('p', { class: 'partner' }, 'You and ', h('strong', {}, name), '.'));
    else out.push(h('p', {}, s.starter ? 'Nobody has joined yet.' : 'You are not paired with anyone now.'));
    if (s.starter && !name) {
      const inv = h('section', { class: 'panel', 'aria-labelledby': 'invite-h' }, h('h2', { id: 'invite-h' }, 'Invite the other person'));
      if (this.made) {
        inv.append(
          h('p', {}, 'Send this link by your own means. It works once, and is ', h('strong', {}, T.valid), '. A new invitation voids this one.'),
          h('label', { for: 'invite-link' }, 'Invitation link'),
          h('input', { id: 'invite-link', class: 'invite-link', type: 'text', readonly: true, value: this.made.link }),
          h('p', {}, 'Or the code alone: ', h('code', { class: 'invite-code' }, this.made.code)),
          h('button', { type: 'button', class: 'button', 'data-key': 'copy', onclick: () => void this.copyLink() }, this.made.copied ? 'Copied' : 'Copy link'),
        );
      } else {
        inv.append(h('p', { class: 'muted' }, s.invite ? `An invitation is waiting until ${new Date(s.invite.expires_at).toLocaleString()}. Its link was shown only when it was made; make a new one to see a link again.` : T.noInvite));
      }
      inv.append(h('button', { type: 'button', class: this.made ? 'button quiet' : 'button primary', 'data-key': 'invite', 'aria-disabled': p.busy ? 'true' : null, onclick: () => void this.pairAction('create_invite') }, p.busy ? 'Making an invitation' : this.made || s.invite ? T.newInvite : T.invite));
      out.push(inv);
    }
    {
      const actions = h('div', { class: 'row pair-actions' });
      if (p.confirm) {
        const leaving = p.confirm === 'leave';
        actions.append(
          h('p', { role: 'status' }, leaving ? (s.starter ? 'Leave the pair? The pair ends for both of you. Your marks stay.' : 'Leave the pair? Your marks stay.') : `Remove ${name}? They leave the pair; their marks stay.`),
          h('button', { type: 'button', class: 'button danger', 'data-key': 'confirm', onclick: () => void this.pairAction(leaving ? 'leave_group' : 'remove_partner') }, leaving ? 'Leave the pair' : `Remove ${name}`),
          h('button', { type: 'button', class: 'button quiet', 'data-key': 'cancel', onclick: () => { p.confirm = null; this.render(); } }, 'Cancel'),
        );
      } else {
        actions.append(h('button', { type: 'button', class: 'button quiet', 'data-key': 'leave', onclick: () => { p.confirm = 'leave'; this.render(); } }, 'Leave the pair'));
        if (s.starter && name) actions.append(h('button', { type: 'button', class: 'button quiet', 'data-key': 'remove', onclick: () => { p.confirm = 'remove'; this.render(); } }, `Remove ${name}`));
      }
      out.push(actions);
    }
    // AC-32: the sharing switch, with what it shares; on only when both have switched it on
    if (name) {
      const sh = s.share;
      const state = (both: boolean, mine: boolean) => (both ? 'On for both of you.' : mine ? `On for you. It starts when ${name} switches it on too.` : `Off. It works only when you and ${name} both switch it on.`);
      out.push(h('section', { class: 'panel', 'aria-labelledby': 'share-h' },
        h('h2', { id: 'share-h' }, 'Sharing'),
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', 'data-key': 'share-titles', checked: sh.titles_mine, 'aria-describedby': 'share-text', disabled: this.shareBusy, onchange: (e: Event) => void this.setSharing('titles', (e.target as HTMLInputElement).checked) }),
          ' ', T.shareTitles),
        h('p', { id: 'share-text' }, shareText(name)),
        h('p', { class: 'muted', role: 'status', 'data-key': 'titles-state' }, state(sh.titles_on, sh.titles_mine)),
        // AC-62: a switch of its own, separate from "Put each other's titles first"
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', 'data-key': 'share-loved', checked: sh.loved_mine, 'aria-describedby': 'loved-text', disabled: this.shareBusy, onchange: (e: Event) => void this.setSharing('loved', (e.target as HTMLInputElement).checked) }),
          ' ', T.shareLoved),
        h('p', { id: 'loved-text' }, lovedText(name)),
        h('p', { class: 'muted', role: 'status', 'data-key': 'loved-state' }, state(sh.loved_on, sh.loved_mine))));
    }
    if (p.message) out.push(h('p', { class: 'error', role: 'alert' }, p.message));
    out.push(h('section', { class: 'panel', 'aria-labelledby': 'data-h' }, h('h2', { id: 'data-h' }, 'Your data'), ...this.dataControls()));
    return out;
  }

  private async copyLink(): Promise<void> {
    const made = this.made;
    if (!made) return;
    try {
      await (this.d.copy ?? ((text: string) => this.d.win.navigator.clipboard.writeText(text)))(made.link);
      if (this.made === made) made.copied = true;
    } catch {
      this.d.win.document.querySelector<HTMLInputElement>('.invite-link')?.select();
    }
    this.render();
  }

  private kindTabs(onPick: (k: Media) => void): HTMLElement {
    return h('div', { class: 'tabs', role: 'group', 'aria-label': 'Films or series' },
      ...(['movie', 'tv'] as Media[]).map((k) => h('button', { type: 'button', class: 'tab', 'data-key': `kind-${k}`, 'aria-pressed': String(this.kind === k), onclick: () => onPick(k) }, kindWord(k))));
  }

  private rateScreen(): Child[] {
    const k = this.kind;
    const c = this.card[k];
    const pick = (kind: Media) => {
      this.kind = kind;
      this.render();
      this.loadRoute();
    };
    const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Tap or rate' },
      h('a', { href: '#/rate', class: 'mode', 'aria-current': this.route === 'rate' ? 'page' : null }, 'Tap what you have seen'),
      h('a', { href: '#/card', class: 'mode', 'aria-current': this.route === 'card' ? 'page' : null }, `Rate them (${c.waiting} waiting)`));
    return [h('h1', {}, this.route === 'card' ? 'Rate what you have seen' : 'Tap what you have seen'), this.kindTabs(pick), modes, ...(this.route === 'card' ? this.cardView(k) : [this.gridPickers(), ...this.gridView(k)])];
  }

  /** AC-27 and AC-28: the decades (any number, each screen from one of them in turn) and the language. */
  private gridPickers(): HTMLElement {
    return h('div', { class: 'pickers' },
      h('div', { class: 'tabs decades', role: 'group', 'aria-label': 'Decades' },
        ...DECADES.map((d) => h('button', { type: 'button', class: 'tab', 'data-key': `decade-${d}`, 'aria-pressed': String(this.decades.includes(d)), onclick: () => this.toggleDecade(d) }, `${d}s`))),
      this.languageSelect('grid-language', this.language, (v) => this.setLanguage(v)));
  }

  private languageSelect(id: string, value: string | null, onPick: (v: string | null) => void): HTMLElement {
    const select = h('select', { id, 'data-key': id, onchange: (e: Event) => onPick((e.target as HTMLSelectElement).value || null) },
      h('option', { value: '' }, T.anyLanguage),
      ...GRID_LANGUAGES.map(([code, label]) => h('option', { value: code }, label)));
    select.value = value ?? '';
    return h('span', { class: 'field' }, h('label', { for: id }, 'Language'), ' ', select);
  }

  private gridView(kind: Media): Child[] {
    const g = this.grid[kind];
    if (g.state === 'down' || g.state === 'error')
      return [h('p', { class: 'error', role: 'alert' }, g.state === 'down' ? T.filmInfoDown : T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-grid', onclick: () => { g.state = 'idle'; void this.loadGrid(kind); } }, T.tryAgain)];
    if (g.state === 'loading' || g.state === 'idle')
      return [h('p', { class: 'muted', role: 'status' }, `Loading ${kind === 'movie' ? 'films' : 'series'} from the ${this.decades[g.turn % this.decades.length]}s`), h('ul', { class: 'grid', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, () => h('li', { class: 'poster placeholder' })))];
    if (!g.items.length && g.exhausted) return [h('p', {}, T.noMoreTitles)];
    if (!g.items.length)
      return [h('p', { role: 'status' }, T.allMarkedSoFar), h('button', { type: 'button', class: 'button primary', 'data-key': 'look-further', onclick: () => { g.state = 'idle'; void this.loadGrid(kind); } }, T.lookFurther)];
    const seen = g.items.filter((x) => g.taps.has(keyOf(x))).length;
    return [
      h('p', { class: 'muted' }, `${kindWord(kind)} from the ${g.decade}s, most voted first. Tap each one you have seen, then press Next.`),
      h('ul', { class: 'grid' }, ...g.items.map((x, i) => {
        const on = g.taps.has(keyOf(x));
        return h('li', {}, h('button', { type: 'button', class: 'poster', 'data-key': `t-${keyOf(x)}`, 'aria-pressed': String(on), onclick: () => this.toggle(kind, x) },
          posterImage(x.poster, i >= 4),
          h('span', { class: 'poster-name' }, x.name, x.year ? h('span', { class: 'year' }, ` (${x.year})`) : null),
          h('span', { class: 'seen-badge', 'aria-hidden': 'true' }, on ? 'Seen' : '')));
      })),
      h('div', { class: 'row sticky' },
        h('p', { class: 'muted', role: 'status' }, `${seen} of ${g.items.length} marked seen`),
        h('button', { type: 'button', class: 'button primary', 'data-key': 'next', 'aria-disabled': g.busy ? 'true' : null, onclick: () => void this.next(kind) }, g.busy ? 'Saving' : 'Next')),
      g.message ? h('p', { class: 'error', role: 'alert' }, g.message) : null,
    ];
  }

  private cardView(kind: Media): Child[] {
    const c = this.card[kind];
    const undoButton = c.undo.length ? h('button', { type: 'button', class: 'button quiet', 'data-key': 'undo', 'aria-keyshortcuts': 'U', onclick: () => void this.undo(kind) }, ...keyed('Undo', KEYS.undo)) : null;
    if (c.state === 'error') return [h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-card', onclick: () => { c.state = 'idle'; void this.loadCard(kind); } }, T.tryAgain)];
    if (c.state !== 'ok') return [h('div', { class: 'rating-card placeholder', role: 'status' }, T.loading)];
    const current = c.queue[0];
    if (!current) return [h('p', {}, T.nothingWaiting), h('div', { class: 'row' }, h('a', { href: '#/rate', class: 'button' }, 'Tap titles'), undoButton)];
    const partner = this.status?.partner?.name ?? 'The other person';
    const asking = current.question === 'seen_it';
    // AC-47: the heading only over the queue's last group, as the database marks it (D-87): a 1-or-2-episode series
    // that the other's rating put first keeps "You watched N episodes" and gets no heading
    const few = current.few === true && !current.question;
    const answers = h('div', { class: 'rate-buttons' },
      h('button', { type: 'button', class: 'button rate', 'data-key': 'seen-yes', 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.answer(kind, true) }, T.seenYes),
      h('button', { type: 'button', class: 'button rate quiet', 'data-key': 'seen-no', 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.answer(kind, false) }, T.seenNo));
    const rateButtons = h('div', { class: 'rate-buttons' },
      ...RATINGS.map((r) => h('button', { type: 'button', class: 'button rate', 'data-key': `rate-${r.value}`, 'aria-keyshortcuts': KEYS[r.value], 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.press(kind, r.value) }, ...keyed(r.label, KEYS[r.value]))),
      h('button', { type: 'button', class: 'button rate quiet', 'data-key': 'rate-skip', 'aria-keyshortcuts': KEYS.skip, 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.press(kind, null) }, ...keyed(SKIP_LABEL, KEYS.skip)));
    return [
      h('p', { class: 'muted', role: 'status' }, `${c.waiting} of your titles waiting`),
      few ? h('h2', { class: 'few-heading' }, T.fewEpisodes) : null,
      h('article', { class: 'rating-card', 'aria-labelledby': 'card-name' },
        posterImage(current.poster, false, true),
        h('div', { class: 'card-body' },
          h('h2', { id: 'card-name' }, current.name ?? 'A title whose name is not stored yet'),
          current.year ? h('p', { class: 'muted' }, String(current.year)) : null,
          current.episodes ? h('p', { class: 'episodes' }, episodesLine(current.episodes)) : null,
          // AC-50: the question, with nothing of the other's but their name
          asking ? h('p', { class: 'notice together-ask', role: 'status' }, togetherAsk(partner)) : null,
          current.question === 'note' ? h('p', { class: 'notice together-note' }, togetherNote(partner)) : null,
          asking ? null : h('div', { class: 'stub-half', 'aria-label': 'Your half of the stub' }, h('span', { class: 'stub-label' }, 'Your half: what did you think?')),
          asking ? answers : rateButtons,
          h('div', { class: 'row' }, undoButton),
          asking ? null : this.keepControl(`card-${keyOf(current)}`, current, c.kept.has(keyOf(current)), (on) => this.keepOnCard(kind, current, on)),
          asking ? null : this.togetherControl(`card-${keyOf(current)}`, current, current.together, (on) => this.togetherOnCard(kind, current, on)))),
      c.message ? h('p', { class: 'error', role: 'alert' }, c.message) : null,
    ];
  }

  /** AC-67 (and AC-13): films, series or both. */
  private kindFilter(prefix: string, current: Media | null, onPick: (f: Media | null) => void): HTMLElement {
    return h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show films, series or both' },
      ...([['Both', null], ['Films', 'movie'], ['Series', 'tv']] as [string, Media | null][]).map(([label, f]) =>
        h('button', { type: 'button', class: 'tab', 'data-key': `${prefix}-${label}`, 'aria-pressed': String(current === f), onclick: () => onPick(f) }, label)));
  }

  /** What a list under Lists shows with no partner (Both liked, New for both, Show each other, We disagree). */
  private alone(s: Status): Child[] {
    const out: Child[] = [h('p', {}, s.starter ? T.inviteFirst : 'You are not paired with anyone now.')];
    if (s.starter) out.push(h('button', { type: 'button', class: 'button primary', 'data-key': 'to-invite', onclick: () => this.go('pair') }, T.invite));
    return out;
  }

  private likedScreen(): Child[] {
    const s = this.status!;
    const l = this.liked;
    const out: Child[] = [h('h1', {}, 'Both liked'), this.listTabs(), this.kindFilter('filter', l.filter, (f) => this.setFilter(f)), this.languageSelect('liked-language', l.language, (v) => this.setLikedLanguage(v))];
    if (!s.partner) return [...out, ...this.alone(s)];
    if (l.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-liked', onclick: () => void this.retryLiked() }, T.tryAgain)];
    if (l.state !== 'ok' || !l.partner || !samePartner(l.partner, s.partner)) return [...out, h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    if (!l.items.length) return [...out, h('p', {}, T.nothingYet)];
    const name = l.partner.name;
    out.push(h('ul', { class: 'stubs' }, ...l.items.map((x) => stub(x.name ?? 'A title whose name is not stored yet', x.year, x.mine, name, x.theirs))));
    if (l.more) out.push(h('button', { type: 'button', class: 'button', 'data-key': 'more', 'aria-disabled': l.busy ? 'true' : null, onclick: () => void this.loadLiked(true) }, 'Show more'));
    return out;
  }

  /** Screen 13, "New for both" (US-8). */
  private newScreen(): Child[] {
    const s = this.status!;
    const n = this.news;
    const kinds = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Films or series' },
      ...(['movie', 'tv'] as Media[]).map((k) => h('button', { type: 'button', class: 'tab', 'data-key': `new-${k}`, 'aria-pressed': String(n.kind === k), onclick: () => this.setNewKind(k) }, kindWord(k))));
    const out: Child[] = [h('h1', {}, T.newForBoth), this.listTabs(), kinds];
    if (!s.partner || n.state === 'alone') return [...out, ...this.alone(s)];
    if (n.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-new', onclick: () => { this.news = freshNew(n.kind); void this.loadNew(); } }, T.tryAgain)];
    const a = n.answer;
    // while it works, the screen says what it is doing (AC-61); an answer already shown stays under it
    if (n.state === 'working' || n.state === 'idle') out.push(h('p', { class: 'muted', role: 'status', 'data-key': 'new-step' }, n.step || T.loading));
    if (!a) return [...out, h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    if (!a.ready) {
      out.push(h('p', { 'data-key': 'new-need' }, a.need_mine > 0 ? needMore(a.need_mine, n.kind) : partnerNotReady(s.partner.name)));
      return out;
    }
    out.push(h('h2', { 'data-key': 'new-heading' }, a.tested ? T.tested : T.guesses));
    if (n.partial && n.state === 'ok') out.push(h('p', { class: 'note', role: 'status' }, T.someUnchecked));
    if (!a.items.length) out.push(h('p', {}, T.noSuggestions));
    else out.push(h('ul', { class: 'suggestions' }, ...a.items.map((x, i) => this.suggestion(x, i, n.kind))));
    if (this.intentMessage) out.push(h('p', { class: 'error', role: 'alert' }, this.intentMessage));
    out.push(h('div', { class: 'test-mine' },
      h('button', { type: 'button', class: 'button', 'data-key': 'test-mine', 'aria-disabled': n.test.state === 'loading' ? 'true' : null, onclick: () => void this.testMine() }, T.testMine),
      n.test.state === 'loading' ? h('p', { class: 'muted', role: 'status' }, T.loading) : null,
      n.test.state === 'error' ? h('p', { class: 'error', role: 'alert' }, T.listError) : null,
      n.test.state === 'ok' && n.test.result ? h('div', { role: 'status', 'data-key': 'test-result' }, ...testText(n.test.result, n.kind).map((line) => h('p', {}, line))) : null));
    return out;
  }

  private suggestion(x: NewItem, i: number, kind: Media): HTMLElement {
    return h('li', { class: 'suggestion', 'data-row': keyOf(x) },
      posterImage(x.poster, i >= 4),
      h('div', { class: 'suggestion-text' },
        this.titleLine(x),
        h('ul', { class: 'reasons small' }, ...x.reasons.map((r) => h('li', {}, reasonText(r, kind)))),
        this.intentControls(x)));
  }

  /** A title's name and year, and the person's own "Want to see" badge (AC-66: shown to that person only). */
  private titleLine(x: Card & { want?: boolean; intent?: Intent }): HTMLElement {
    const want = x.want !== undefined && this.intentNow(x as { media: Media; id: number; want: boolean; intent?: Intent }) === 'want';
    return h('div', { class: 'stub-title' }, h('span', { class: 'stub-name' }, x.name ?? 'A title whose name is not stored yet'), x.year ? h('span', { class: 'muted' }, ` ${x.year}`) : null,
      want ? h('span', { class: 'sample-tag want-badge' }, T.wantToSee) : null);
  }

  /** The intent a title's buttons show: the value being saved, else the saved one. */
  private intentNow(x: { media: Media; id: number; want: boolean; intent?: Intent }): Intent {
    const k = keyOf(x);
    return this.intending.has(k) ? this.intending.get(k)! : intentOf(x);
  }

  /** AC-66: "Want to see" and "Not for me" on a suggested or shown title, each pressed again to take it back; CR-44:
   * "Seen it", after which the card says the title waits on Rate. */
  private intentControls(x: { media: Media; id: number; name: string | null; want: boolean; intent?: Intent; seen?: boolean }): HTMLElement {
    const k = keyOf(x);
    if (x.seen)
      return h('div', { class: 'intents' }, h('p', { class: 'small', role: 'status', 'data-key': `seen-note-${k}` }, T.seenNote, ' ',
        h('a', { href: '#/card', 'data-key': `rate-it-${k}`, onclick: () => { this.kind = x.media; } }, T.rateIt)));
    const now = this.intentNow(x);
    const saving = this.intending.has(k) || this.seeing.has(k) ? 'true' : null;
    const press = (v: 'want' | 'not_for_me') => void this.setIntent(x, now === v ? null : v);
    return h('div', { class: 'intents' },
      h('div', { class: 'row', role: 'group', 'aria-label': `Your view of ${x.name ?? 'this title'}` },
        // aria-disabled, not disabled, while saving: a disabled button would drop the keyboard focus (F2-1)
        h('button', { type: 'button', class: 'button quiet', 'data-key': `want-${k}`, 'aria-pressed': String(now === 'want'), 'aria-disabled': saving, onclick: () => press('want') }, T.wantToSee),
        h('button', { type: 'button', class: 'button quiet', 'data-key': `not-${k}`, 'aria-pressed': String(now === 'not_for_me'), 'aria-disabled': saving, onclick: () => press('not_for_me') }, T.notForMe),
        h('button', { type: 'button', class: 'button quiet', 'data-key': `seen-${k}`, 'aria-disabled': saving, onclick: () => void this.markSeen(x) }, T.seenIt)),
      now === 'not_for_me' ? h('p', { class: 'small muted' }, T.notForMeNote) : null);
  }

  /** Screen 13, "Show each other": "Show me" and "Show <name>" (AC-62 to AC-64, AC-66 to AC-68). */
  private showScreen(): Child[] {
    const s = this.status!;
    const v = this.show;
    const out: Child[] = [h('h1', {}, T.showEachOther), this.listTabs(), this.kindFilter('sfilter', v.filter, (f) => {
      this.show = freshShow(f);
      void this.loadShow(false);
    })];
    if (!s.partner || v.state === 'alone') return [...out, ...this.alone(s)];
    if (v.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-show', onclick: () => void this.retryList('show') }, T.tryAgain)];
    if (v.state !== 'ok' || !v.partner || !samePartner(v.partner, s.partner)) return [...out, h('p', { class: 'muted', role: 'status' }, T.loading), h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    const name = v.partner.name;
    if (!v.on) return [...out, h('p', { 'data-key': 'show-off' }, showOff(name, s.share.loved_mine)), h('a', { href: '#/pair', class: 'button' }, 'Pair and sharing')];
    out.push(h('section', { class: 'show-list', 'aria-labelledby': 'show-me-h' },
      h('h2', { id: 'show-me-h' }, T.showMe),
      h('p', { class: 'muted' }, showMeLead(name)),
      v.forMe.length
        ? h('ul', { class: 'suggestions', 'data-key': 'show-me' }, ...v.forMe.map((x, i) => h('li', { class: 'suggestion', 'data-row': keyOf(x) },
          posterImage(x.poster, i >= 4),
          h('div', { class: 'suggestion-text' }, this.titleLine(x), this.intentControls(x)))))
        : h('p', { 'data-key': 'show-me-empty' }, showMeEmpty(name))));
    if (this.intentMessage) out.push(h('p', { class: 'error', role: 'alert' }, this.intentMessage));
    out.push(h('section', { class: 'show-list', 'aria-labelledby': 'show-them-h' },
      h('h2', { id: 'show-them-h' }, showThem(name)),
      h('p', { class: 'muted' }, showThemLead(name)),
      v.forThem.length
        ? h('ul', { class: 'suggestions', 'data-key': 'show-them' }, ...v.forThem.map((x, i) => h('li', { class: 'suggestion', 'data-row': keyOf(x) },
          posterImage(x.poster, i >= 4),
          h('div', { class: 'suggestion-text' }, this.titleLine(x)))))
        : h('p', { 'data-key': 'show-them-empty' }, showThemEmpty(name))));
    if (v.moreForMe || v.moreForThem) out.push(h('button', { type: 'button', class: 'button', 'data-key': 'show-more', 'aria-disabled': v.busy ? 'true' : null, onclick: () => void this.loadShow(true) }, 'Show more'));
    return out;
  }

  /** Screen 13, "We disagree" (AC-65, AC-67, AC-68): both ratings on the torn stub. */
  private disagreeScreen(): Child[] {
    const s = this.status!;
    const v = this.disagree;
    const out: Child[] = [h('h1', {}, T.weDisagree), this.listTabs(), this.kindFilter('dfilter', v.filter, (f) => {
      this.disagree = freshDisagree(f);
      void this.loadDisagree(false);
    })];
    if (!s.partner) return [...out, ...this.alone(s)];
    if (v.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-disagree', onclick: () => void this.retryList('disagree') }, T.tryAgain)];
    if (v.state !== 'ok' || !v.partner || !samePartner(v.partner, s.partner)) return [...out, h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    if (!v.items.length) return [...out, h('p', { 'data-key': 'disagree-empty' }, T.disagreeEmpty)];
    const name = v.partner.name;
    out.push(h('ul', { class: 'stubs', 'data-key': 'disagree-list' }, ...v.items.map((x) => stub(x.name ?? 'A title whose name is not stored yet', x.year, x.mine, name, x.theirs))));
    if (v.more) out.push(h('button', { type: 'button', class: 'button', 'data-key': 'disagree-more', 'aria-disabled': v.busy ? 'true' : null, onclick: () => void this.loadDisagree(true) }, 'Show more'));
    return out;
  }

  /** Lists: Both liked, New for both, Show each other, We disagree and Your ratings. */
  private listTabs(): HTMLElement {
    const link = (r: Route, label: string) => h('a', { href: `#/${r}`, class: 'mode', 'aria-current': this.route === r ? 'page' : null }, label);
    return h('div', { class: 'modes', role: 'group', 'aria-label': 'Lists' }, link('lists', 'Both liked'), link('new', T.newForBoth), link('show', T.showEachOther), link('disagree', T.weDisagree), link('ratings', 'Your ratings'));
  }

  /** AC-37: "Keep to myself", with its two lines. */
  private keepControl(id: string, item: { media: Media; id: number }, on: boolean, onChange: (on: boolean) => void): HTMLElement {
    const name = this.status?.partner?.name ?? 'The other person';
    // while its save runs, the box shows the value being saved and cannot be changed (CR-20)
    const saving = this.keeping.get(keyOf(item));
    return h('div', { class: 'keep' },
      h('label', { class: 'switch' },
        // aria-disabled, not disabled: a disabled box cannot keep the focus, so a keyboard toggle would drop it to the
        // page (F2-1); a change made meanwhile is not sent, and the box is drawn again with the value being saved
        h('input', { type: 'checkbox', 'data-key': `keep-${id}`, checked: saving ?? on, 'aria-disabled': saving !== undefined ? 'true' : null, 'aria-describedby': `keep-text-${id}`, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }),
        ' ', T.keepToMyself),
      h('p', { id: `keep-text-${id}`, class: 'small muted' }, keepText(name).join(' ')));
  }

  /** AC-49: "We watched this together", with what it does; only in a pair, and only on a title marked seen. */
  private togetherControl(id: string, item: { media: Media; id: number }, on: boolean, onChange: (on: boolean) => void): HTMLElement | null {
    const name = this.status?.partner?.name;
    if (!name) return null;
    const saving = this.pressing.get(keyOf(item));
    return h('div', { class: 'keep' },
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', 'data-key': `together-${id}`, checked: saving ?? on, 'aria-disabled': saving !== undefined ? 'true' : null, 'aria-describedby': `together-text-${id}`, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }),
        ' ', T.watchedTogether),
      h('p', { id: `together-text-${id}`, class: 'small muted' }, togetherText(name)));
  }

  /** Screen 9, "Your ratings" (AC-30). */
  private ratingsScreen(): Child[] {
    const l = this.ratings;
    const kinds = this.kindFilter('rfilter', l.media, (f) => this.setRatingsFilter({ media: f }));
    const rating = h('select', { id: 'ratings-rating', 'data-key': 'ratings-rating', onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value; this.setRatingsFilter({ rating: v === '' ? null : Number(v) }); } },
      h('option', { value: '' }, 'Any rating'), ...RATINGS.map((r) => h('option', { value: String(r.value) }, r.label)), h('option', { value: '0' }, 'Not rated yet'));
    rating.value = l.rating === null ? '' : String(l.rating);
    const out: Child[] = [h('h1', {}, 'Your ratings'), this.listTabs(), kinds,
      h('div', { class: 'pickers' }, h('span', { class: 'field' }, h('label', { for: 'ratings-rating' }, 'Rating'), ' ', rating), this.languageSelect('ratings-language', l.language, (v) => this.setRatingsFilter({ language: v })))];
    if (l.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-ratings', onclick: () => this.setRatingsFilter({}) }, T.tryAgain)];
    if (l.state !== 'ok') return [...out, h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    if (!l.items.length) return [...out, h('p', {}, T.noRatings)];
    out.push(h('ul', { class: 'ratings' }, ...l.items.map((x) => {
      const k = keyOf(x);
      const now = x.rating ? ratingLabel(x.rating) : x.skipped ? SKIP_LABEL : 'Not rated yet';
      return h('li', { class: 'rating-row', 'data-row': k },
        h('div', { class: 'stub-title' }, h('span', { class: 'stub-name' }, x.name ?? 'A title whose name is not stored yet'), x.year ? h('span', { class: 'muted' }, ` ${x.year}`) : null, h('span', { class: 'muted' }, ` · ${kindWord(x.media) === 'Films' ? 'Film' : 'Series'}`)),
        h('p', { class: 'now' }, 'Your rating: ', h('strong', {}, now)),
        h('div', { class: 'rate-buttons small', role: 'group', 'aria-label': `Change your rating of ${x.name ?? 'this title'}` },
          ...RATINGS.map((r) => h('button', { type: 'button', class: 'button rate', 'data-key': `r-${k}-${r.value}`, 'aria-pressed': String(x.rating === r.value), onclick: () => void this.rateFromList(x, r.value) }, r.label)),
          h('button', { type: 'button', class: 'button rate quiet', 'data-key': `r-${k}-skip`, 'aria-pressed': String(x.skipped), onclick: () => void this.rateFromList(x, null) }, SKIP_LABEL),
          h('button', { type: 'button', class: 'button quiet', 'data-key': `r-${k}-remove`, onclick: () => void this.removeFromList(x) }, 'Remove mark')),
        this.keepControl(`r-${k}`, x, x.private, (on) => void this.setKept(x, on, (ok) => {
          if (!ok) l.message = T.notSaved;
          else {
            x.private = on;
            // "Keep to myself" takes back "We watched this together" (AC-49)
            if (on) x.together = false;
            this.cardChanged(x);
          }
        })),
        this.togetherControl(`r-${k}`, x, x.together, (on) => void this.setTogether(x, on, (ok) => {
          if (!ok) l.message = T.notSaved;
          else {
            x.together = on;
            // pressing it ends "Keep to myself" (AC-49)
            if (on) x.private = false;
            this.cardChanged(x);
          }
        })));
    })));
    if (l.message) out.push(h('p', { class: 'error', role: 'alert' }, l.message));
    if (l.more) out.push(h('button', { type: 'button', class: 'button', 'data-key': 'ratings-more', 'aria-disabled': l.busy ? 'true' : null, onclick: () => void this.loadRatings(true) }, 'Show more'));
    return out;
  }
}

/** A button's text with its key (AC-31): the key shows, and aria-keyshortcuts names it for assistive technology. */
function keyed(label: string, key: string): Child[] {
  return [h('span', { class: 'label' }, label), ' ', h('kbd', { 'aria-hidden': 'true' }, key)] as Child[];
}

/** Saves text as a file through a download link (AC-35). */
function saveFile(win: Window, name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = win.document.createElement('a');
  a.href = url;
  a.download = name;
  win.document.body.append(a);
  a.click();
  a.remove();
  win.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A title from /api/details as save_titles takes it: the listing fields as `title`, and the details when given. */
function saveItem(x: DetailItem | TitleItem): { media: Media; id: number; title: TitleItem; details?: DetailItem['details'] } {
  const { details, ...title } = x as DetailItem;
  return details ? { media: x.media, id: x.id, title, details } : { media: x.media, id: x.id, title };
}

/** A poster, or a title card where there is none. Each image has a width and a height; later ones load lazily. */
function posterImage(path: string | null, lazy: boolean, big = false): HTMLElement {
  if (!path) return h('span', { class: big ? 'poster-img none big' : 'poster-img none', 'aria-hidden': 'true' }, 'No poster');
  return h('img', { class: big ? 'poster-img big' : 'poster-img', src: `${POSTER_BASE}${path}`, alt: '', width: 342, height: 513, loading: lazy ? 'lazy' : null, decoding: 'async' });
}

/** The torn stub: your half and the other's half, joined (the signature, SPEC.md "Design"). */
export function stub(title: string, year: number | null, mine: number, otherName: string, theirs: number | null, sample = false): HTMLElement {
  return h('li', { class: 'stub' },
    h('div', { class: 'stub-title' }, h('span', { class: 'stub-name' }, title), year ? h('span', { class: 'muted' }, ` ${year}`) : null, sample ? h('span', { class: 'sample-tag' }, 'Sample') : null),
    h('div', { class: 'stub-halves' },
      h('div', { class: 'stub-half mine' }, h('span', { class: 'who' }, 'You'), h('span', { class: 'what' }, ratingLabel(mine))),
      h('div', { class: 'stub-half theirs' }, h('span', { class: 'who' }, otherName), h('span', { class: 'what' }, theirs === null ? '' : ratingLabel(theirs)))));
}

/** AC-1: a sample of two joined stubs, with an invented title, labelled "Sample". */
export function sampleStubs(): HTMLElement {
  return h('div', { class: 'sample', 'aria-label': 'A sample of Both liked' },
    h('ul', { class: 'stubs' }, stub('Paper Moons over Quillby (an invented title)', 1994, 4, 'The other person', 3, true)));
}
