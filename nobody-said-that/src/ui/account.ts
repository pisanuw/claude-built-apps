/**
 * Who is signed in, and where their progress lives (AC-32 to AC-34; S3-1, S3-2, S3-4).
 *
 * - Signed out, the progress is this browser's guest records (`nobody-said-that.progress`, `solves`).
 * - Signed in, it is the account's `solves` rows, read once per sign-in and kept in the page's memory; a case solved
 *   signed in goes to `record_solve`, never to the key.
 * - At a sign-in, or a load with a session, the page calls `touch_person()` once for that person, and runs the merge
 *   once per person in the page load: records this person's earlier merge claimed (`pending`) are sent; guest records
 *   join the account only after the person's yes (S3-2), when they are claimed (moved to `pending` under the person's
 *   id) and sent. Each saved or invalid record leaves the key; any other failure leaves it for the next load.
 * - A change of person (another sign-in, or a "Sign out" press) ends everything of the last person: the page's
 *   memory, a merge in flight (its later answers are ignored), the question, and their unsaved records, which are
 *   deleted instead of handed on. The notebook draft follows S3-4's rule.
 * - Every request names the person it is for, and goes with that person's token (src/signin.ts; R5.3-1, D-100).
 * - "Sign out" pressed in another tab tells this one (`Tabs`), which removes that person's unsaved records again: a
 *   merge here may have written them back from a view of the key that did not yet show the other tab's removal
 *   (R5.3-2, D-101). A message heard more than a few seconds after the press is ignored (R5.F-3, D-104).
 *
 * The sign-in library sends `SIGNED_IN` again each time the tab becomes visible (knowledge/README.md, 2026-11-20), and
 * twice at a load: only a person different from the last one counts as a sign-in.
 *
 * When the sign-in module does not load, a page that waited for it says "Could not load your progress." with "Try
 * again", which loads it again, and a solve that waited is "Not saved to your account." (R5.1-1, D-71).
 */
import { CASES } from '../core/cases';
import { ACCOUNT_TEXT, SIGNIN_FAILED } from '../core/messages';
import { declinedTag, mergeProgress, withSolve, type Progress, type Solve, type StoredKey } from '../core/progress';
import type { AccountApi, AdminAnswer, PersonRow, SolveRow } from '../lib/account-api';
import { DRAFT_KEY } from './make-view';
import { browserStore, type LocalKey, type ProgressStore } from './progress-store';

export interface Person {
  id: string;
  email: string | null;
}

/** What the sign-in module hands the page once it has loaded (src/signin.ts). */
export interface AuthLink {
  /** Calls back with the person now and on every change of the sign-in; returns a function that stops it. */
  subscribe(callback: (person: Person | null) => void): () => void;
  /** The account's data, or null in a build without Supabase env (nobody can sign in there). */
  api: AccountApi | null;
  /** The template's "Delete my account" control, for `#/data` (AC-36), for `personId`, the person the page shows; `onDeleted` runs once the account is deleted. */
  deleteControl(onDeleted: (message: string) => void, personId: string): HTMLElement;
}

export type AccountState = 'loading' | 'ready' | 'error';

/** The question of S3-2, while it waits for an answer. */
export interface Question {
  user: string;
  count: number;
}

/** The app's own channel between its tabs: "Sign out" was pressed for a person (R5.3-2, D-101). */
export const TABS_CHANNEL = 'nobody-said-that.tabs';

/** This app's other tabs: tells them of a "Sign out" press, and hears of theirs. */
export interface Tabs {
  signedOut(user: string): void;
  onSignedOut(listener: (user: string) => void): () => void;
}

/**
 * A "Sign out" message older than this is not acted on (R5.F-3, D-104). The race it closes, another tab's write from a
 * view of the key that does not show the press yet, lasts milliseconds; a message heard seconds late could find
 * records the same person has claimed since, after signing in again and saying "Yes".
 */
export const TABS_LATE_MS = 3000;

/**
 * `Tabs` over a BroadcastChannel, which stores nothing; without one, no other tab is told. Each message carries the
 * time of the press, by this browser's clock, which its tabs share.
 */
export function browserTabs(win: Window, now: () => number = () => Date.now()): Tabs {
  const Channel = (win as Window & { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof Channel === 'function') channel = new Channel(TABS_CHANNEL);
  } catch {
    channel = null;
  }
  return {
    signedOut(user) {
      try {
        channel?.postMessage({ signedOut: user, at: now() });
      } catch {
        /* no other tab is told */
      }
    },
    onSignedOut(listener) {
      const onMessage = (e: MessageEvent) => {
        const data = e.data as { signedOut?: unknown; at?: unknown } | null;
        const user = data?.signedOut;
        const at = data?.at;
        if (typeof user === 'string' && typeof at === 'number' && Math.abs(now() - at) <= TABS_LATE_MS) listener(user);
      };
      channel?.addEventListener('message', onMessage);
      return () => channel?.removeEventListener('message', onMessage);
    },
  };
}

/** sessionStorage: who signed in on this tab since the last "Sign out" press (S3-4). */
export const TAB_PERSON_KEY = 'nobody-said-that.signed-in-here';
/** sessionStorage: the route to come back to from Google, which returns to the origin and path only (AC-35). */
export const RETURN_KEY = 'nobody-said-that.return-to';

const IDS: ReadonlySet<string> = new Set(CASES.map((c) => c.id));

function session(win: Window): Storage | null {
  try {
    return win.sessionStorage;
  } catch {
    return null;
  }
}
function sessionGet(win: Window, key: string): string | null {
  try {
    return session(win)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function sessionSet(win: Window, key: string, value: string | null): void {
  try {
    if (value === null) session(win)?.removeItem(key);
    else session(win)?.setItem(key, value);
  } catch {
    /* a blocked store keeps nothing */
  }
}

/**
 * True when the page may load signed in: supabase-js keeps the session in localStorage under `sb-<ref>-auth-token`, and
 * a return from Google carries `?code=`. The page then waits for the sign-in library before drawing what depends on
 * the person, instead of drawing a guest's page first (AC-33).
 */
export function sessionHint(win: Window, url: string | undefined): boolean {
  if (!url) return false;
  try {
    if (new URL(win.location.href).searchParams.has('code')) return true;
    const ref = new URL(url).hostname.split('.')[0];
    return win.localStorage.getItem(`sb-${ref}-auth-token`) !== null;
  } catch {
    return false;
  }
}

/**
 * Before leaving for Google: keeps the route on screen for the way back, in this tab only (AC-35). From the home page
 * there is nothing to keep, and an older value is removed, so it cannot open later (R5.3-3 b).
 */
export function keepRoute(win: Window): void {
  const hash = win.location.hash;
  sessionSet(win, RETURN_KEY, /^#\/./.test(hash) && hash.length <= 9000 ? hash : null);
}

/** What the sign-in service adds to the address when it refuses a sign-in (a "Cancel" on Google's screen). */
const AUTH_ERROR_PARAMS = ['error', 'error_code', 'error_description'];

/**
 * At load: the route kept before leaving for Google is removed, and shown again when the page came back to the bare
 * address (AC-34: "removed once it has been used"). A page opened with a route of its own keeps it. A refused sign-in
 * comes back with its error in the query and after the `#` (`#error=access_denied&...`): that hash is no route, so it
 * counts as the bare address, and the error is taken out of the address, so the person is back where they were rather
 * than on "Nothing here." (R5.3-3 a).
 */
export function takeRoute(win: Window): void {
  const kept = sessionGet(win, RETURN_KEY);
  if (kept !== null) sessionSet(win, RETURN_KEY, null);
  const url = new URL(win.location.href);
  let changed = false;
  for (const name of AUTH_ERROR_PARAMS) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name);
      changed = true;
    }
  }
  const hash = url.hash;
  const route = hash.startsWith('#/') ? hash : '';
  if (route !== hash) changed = true;
  const home = route === '' || route === '#/';
  const next = home && kept !== null && /^#\/./.test(kept) && kept.length <= 9000 ? kept : route;
  if (next !== route) changed = true;
  if (changed) win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${next}`);
}

/**
 * A page restored from the browser's back-forward cache (Back from Google's screen) did not load again, so `takeRoute`
 * did not run: the kept route is removed then, so a later load does not open it (R5.3-3 b). Returns the remover.
 */
export function forgetRouteOnReturn(win: Window): () => void {
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) sessionSet(win, RETURN_KEY, null);
  };
  win.addEventListener('pageshow', onShow);
  return () => win.removeEventListener('pageshow', onShow);
}

/** The export of `#/data` (AC-36, P-4): the person's `people` row and `solves` rows. */
export function exportText(person: PersonRow | null, solves: readonly SolveRow[]): string {
  return `${JSON.stringify({ people: person, solves }, null, 2)}\n`;
}

export class Account {
  private readonly guest: ProgressStore;
  private link: AuthLink | null = null;
  private known: boolean;
  private person: Person | null = null;
  /** Grows at each change of person: an answer that comes back after one is ignored. */
  private gen = 0;
  private records: Progress = {};
  private status: AccountState = 'ready';
  private readonly merged = new Set<string>();
  private question: Question | null = null;
  private readonly sending = new Set<number>();
  private draftCleared = false;
  private readonly progressListeners = new Set<() => void>();
  private readonly personListeners = new Set<(draftCleared: boolean, first: boolean) => void>();
  private readonly questionListeners = new Set<() => void>();
  private readonly waiting: (() => void)[] = [];
  /** Set when the sign-in module failed to load: runs the load again ("Try again"). */
  private reattach: (() => void) | null = null;
  /** How many times the sign-in module failed to load or start on this page (R5.2-3). */
  private failures = 0;
  /** Grows at each "Delete my progress": a read or a merge from before it is not applied (R5.1-4). */
  private cut = 0;
  /** `record_solve` requests not answered yet: "Delete my progress" waits for them, so none is run after it. */
  private readonly inflight = new Set<Promise<unknown>>();
  /**
   * How many of this person's claimed guest records the last send left unsaved (AC-57): the count shown while a send runs
   * again. When no send runs, the count is read from the key (R6.1-3).
   */
  private unsent = 0;
  /**
   * The person's generation while their "Delete my progress" runs: no record of theirs is sent meanwhile, and the
   * message's "Try again" is unavailable (R6.1-3). A deletion of an earlier person's does not hold the next one's.
   */
  private deletingGen: number | null = null;
  /** Rows a send saved while "Delete my progress" ran: shown if the deletion fails (R6.2-3). */
  private heldBack: SolveRow[] = [];
  /** The bar's own "Try again" after the sign-in module failed on a page that knew it was signed out (AC-43). */
  private relink: (() => void) | null = null;

  private readonly tabs: Tabs | null;

  /**
   * @param known false when the page may load signed in (`sessionHint`): until the sign-in library answers, what
   * depends on the person shows "Loading your cases...".
   * @param tabs the app's other tabs (main.ts passes `browserTabs`); without it, no other tab is told of "Sign out".
   */
  constructor(
    private readonly win: Window,
    private readonly key: LocalKey,
    options: { known: boolean; tabs?: Tabs } = { known: true },
  ) {
    this.guest = browserStore(win, key);
    this.known = options.known;
    this.tabs = options.tabs ?? null;
    key.subscribe(() => {
      if (this.known && !this.person) this.notifyProgress();
    });
    // R5.3-2: the other tab removed this person's unsaved records at its press; a merge here may have put them back
    // since, from a view of the key that did not show the removal yet. They go again, and the merge here, which reads
    // the key before each record, stops.
    this.tabs?.onSignedOut((user) => this.key.update((k) => (k.pending?.user === user ? { ...k, pending: null } : k)));
  }

  /** Connects the sign-in library (once it has loaded). */
  attach(link: AuthLink): () => void {
    this.link = link;
    this.reattach = null;
    this.relink = null;
    return link.subscribe((person) => this.setPerson(person));
  }

  /**
   * The sign-in module did not load, or did not start (R5.1-1). While the person is not known, the pages say "Could
   * not load your progress." with "Try again", which runs `again`; a solve that waited for the person answers "not
   * saved". A page that already knew it was signed out has nothing to wait for and stays as it is.
   */
  linkFailed(again: () => void): void {
    this.relink = again;
    if (this.known) return;
    this.reattach = again;
    this.failures++;
    for (const resolve of this.waiting.splice(0)) resolve();
    this.notifyProgress();
  }

  /**
   * True when the sign-in module failed again after being loaded again ("Try again", or a solve): its file may be gone
   * after a deploy, and then only a reload helps, so the error lines say to reload (R5.2-3, D-76). The first failure
   * keeps AC-33's words.
   */
  reloadAdvised(): boolean {
    return !this.known && this.failures > 1;
  }

  /** Signed in (true), signed out (false), or not known yet (null). */
  signedIn(): boolean | null {
    return this.known ? this.person !== null : null;
  }

  currentPerson(): Person | null {
    return this.person;
  }

  /** A number that changes at each change of person, for views that must drop an answer from before it. */
  generation(): number {
    return this.gen;
  }

  state(): AccountState {
    if (!this.known) return this.reattach ? 'error' : 'loading';
    return this.person ? this.status : 'ready';
  }

  /** The progress the page shows: the account's when signed in, this browser's guest records when not. */
  read(): Progress {
    if (!this.known) return {};
    return this.person ? this.records : this.guest.read();
  }

  /** The guest records of this browser (`#/data`, signed out): records claimed by a person are never counted (S3-1). */
  deviceProgress(): Progress {
    return this.guest.read();
  }

  /**
   * Keeps a solve: in the account when signed in (true once `record_solve` kept it), in this browser when not. Before
   * the sign-in library has answered, it waits for it; when the library could not be loaded, it loads it again first,
   * and answers false if that fails too (R5.1-1).
   */
  async record(id: string, solve: Solve): Promise<boolean> {
    if (!this.known) {
      const waited = new Promise<void>((resolve) => this.waiting.push(resolve));
      if (this.reattach) this.retry();
      await waited;
      if (!this.known) return false;
    }
    const person = this.person;
    if (!person || !this.link?.api) {
      this.guest.record(id, solve);
      this.notifyProgress();
      return true;
    }
    const gen = this.gen;
    const answer = await this.track(this.link.api.record(person.id, id, solve));
    if (gen !== this.gen) return false;
    if (!answer.ok) return false;
    this.apply(answer.row);
    return true;
  }

  /**
   * After "Could not load your progress." (AC-33): reads the account's records again, or, when the sign-in module
   * failed to load, loads it again (R5.1-1).
   */
  retry(): void {
    if (!this.known && this.reattach) {
      const again = this.reattach;
      this.reattach = null;
      this.notifyProgress();
      again();
    } else if (this.person && this.status === 'error') this.load();
  }

  /**
   * The top bar's "Try again" after "Sign-in did not load." (AC-43): loads the module again, through `retry` when the
   * pages are waiting for it too.
   */
  retryLink(): void {
    if (this.reattach) return this.retry();
    const again = this.relink;
    this.relink = null;
    again?.();
  }

  /**
   * Guest records this person said "Yes" to that are not in the account yet (AC-57): the count, or 0. While a send runs
   * it is what the last send left (0 before the first has ended), so the message neither comes early nor jumps; when no
   * send runs, it is what still waits in the key under this person's id, so a send that a deletion cut short, a deletion
   * that failed and a deletion that succeeded each leave the true count (R6.1-3 b).
   */
  unsavedCount(): number {
    const person = this.person;
    if (!person) return 0;
    if (this.sending.has(this.gen)) return this.unsent;
    return this.waitingIn(person.id);
  }

  /** How many records claimed by `user` wait in the key. */
  private waitingIn(user: string): number {
    const pending = this.key.read().pending;
    return pending?.user === user ? Object.keys(pending.solves).length : 0;
  }

  /**
   * True while "Try again" sends the unsaved records, or "Delete my progress" runs (the button is then unavailable,
   * AC-57; R6.1-3 a).
   */
  resending(): boolean {
    return this.person !== null && (this.sending.has(this.gen) || this.deletingProgress());
  }

  /** "Try again" under AC-57's message: sends this person's waiting records again; not while a deletion runs (R6.1-3 a). */
  resend(): void {
    const person = this.person;
    if (!person || this.deletingProgress() || this.unsavedCount() === 0 || this.sending.has(this.gen)) return;
    void this.send(person.id, this.gen);
  }

  /** True while "Delete my progress" runs: the question's "Yes" waits for it to end (R6.1-3 a). */
  deletingProgress(): boolean {
    return this.deletingGen === this.gen;
  }

  subscribe(listener: () => void): () => void {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  }

  /**
   * Calls `listener` at each change of person, with whether the notebook draft was cleared (AC-34), and whether this
   * is the library's first answer on a page that did not know the person yet (nothing of anyone was shown before it).
   */
  onPerson(listener: (draftCleared: boolean, first: boolean) => void): () => void {
    this.personListeners.add(listener);
    return () => this.personListeners.delete(listener);
  }

  /** The question waiting for an answer (S3-2), if any. */
  pendingQuestion(): Question | null {
    return this.question;
  }

  onQuestion(listener: () => void): () => void {
    this.questionListeners.add(listener);
    return () => this.questionListeners.delete(listener);
  }

  /** "Yes": the guest records are claimed by the person and sent. "No": they stay this browser's, and are not asked about again. */
  answer(yes: boolean): void {
    const q = this.question;
    if (!q || q.user !== this.person?.id) return;
    // A "Yes" during "Delete my progress" would send records the deletion does not wait for (R6.1-3 a).
    if (yes && this.deletingProgress()) return;
    this.question = null;
    this.notifyQuestion();
    if (yes) {
      this.key.update((k) => ({ solves: {}, pending: { user: q.user, solves: mergeProgress(k.pending?.user === q.user ? k.pending.solves : {}, k.solves) }, declined: {} }));
      void this.send(q.user, this.gen);
    } else {
      // Kept under a tag that does not reveal the id, so nothing of this person is left in the key for the next (R5.1-5).
      this.key.update((k) => ({ ...k, declined: { ...k.declined, [declinedTag(q.user)]: Object.keys(k.solves).sort() } }));
    }
  }

  /**
   * "Sign out" was pressed (a capture-phase listener runs this before the library signs out): what is still unsaved
   * of this person is deleted, not handed on, and so is the notebook draft and the tab's last person (AC-32, AC-34).
   */
  signOutPressed(): void {
    const user = this.person?.id ?? null;
    this.gen++;
    this.question = null;
    this.key.update((k) => (k.pending ? { ...k, pending: null } : k));
    // The message reads the key, which no longer holds them: it goes at the press.
    this.notifyQuestion();
    // The other tabs remove them again, in case a merge there writes them back (R5.3-2).
    if (user) this.tabs?.signedOut(user);
    sessionSet(this.win, DRAFT_KEY, null);
    sessionSet(this.win, TAB_PERSON_KEY, null);
    this.draftCleared = true;
  }

  /**
   * "Delete my progress" (AC-36): the account's rows, and the records of this person still waiting in the key (S3-1).
   * The merge stops first, and a save already sent is answered before the deletion is, so the server runs no save of
   * the person's after it; a read or a save that answers later is not shown (R5.1-4). When the deletion fails, the
   * saves it held back are shown after all, since nothing removed them (R6.2-3).
   */
  async deleteProgress(): Promise<void> {
    const person = this.person;
    const api = this.link?.api;
    if (!person || !api) throw new Error('not signed in');
    const gen = this.gen;
    this.cut++;
    this.deletingGen = gen;
    this.heldBack = [];
    this.notifyQuestion();
    try {
      await Promise.all([...this.inflight].map((request) => request.catch(() => undefined)));
      if (gen !== this.gen) throw new Error('the person changed');
      try {
        await api.deleteSolves(person.id);
      } catch (e) {
        if (gen === this.gen) {
          // A read the deletion made the page drop is made again.
          if (this.status === 'loading') this.load();
          // The saves it held back are in the account still (R6.2-3).
          for (const row of this.heldBack.splice(0)) this.apply(row);
        }
        throw e;
      }
      // Only this person's waiting records: another person may have signed in meanwhile (R5.1-4).
      this.key.update((k) => (k.pending?.user === person.id ? { ...k, pending: null } : k));
    } finally {
      if (this.deletingGen === gen) this.deletingGen = null;
      this.heldBack = [];
      // The message follows what is left in the key: none after a deletion, the same count after one that failed; and
      // it is the count the next "Try again" shows while it sends (AC-57, Manager's re-check at ceaf551).
      if (gen === this.gen) this.setUnsent(this.waitingIn(person.id));
    }
    if (gen !== this.gen) return;
    this.cut++;
    this.records = {};
    this.status = 'ready';
    this.notifyProgress();
  }

  /** After "Delete my account": this person's records still waiting in the key go too (S3-1). */
  accountDeleted(user: string): void {
    this.key.update((k) => (k.pending?.user === user ? { ...k, pending: null } : k));
    // The message reads the key, which no longer holds them (R6.1-7).
    this.notifyQuestion();
  }

  /** "Clear progress on this device" (AC-36): the whole key (S3-1). */
  clearDevice(): void {
    this.key.clear();
    this.notifyProgress();
  }

  /** The file of "Download my progress": read fresh from the account. */
  async exportFile(): Promise<string> {
    const api = this.link?.api;
    if (!this.person || !api) throw new Error('not signed in');
    const user = this.person.id;
    const [person, solves] = await Promise.all([api.person(user), api.solves(user)]);
    return exportText(person, solves);
  }

  /** `admin_users()` for the person signed in. */
  async adminUsers(): Promise<AdminAnswer> {
    const api = this.link?.api;
    if (!this.person || !api) return { ok: false };
    return api.adminUsers(this.person.id);
  }

  /** The template's "Delete my account" for `personId`, the person the page shows, once the sign-in library has loaded. */
  deleteControl(onDeleted: (message: string) => void, personId: string): HTMLElement | null {
    return this.link?.deleteControl(onDeleted, personId) ?? null;
  }

  // ---- A change of person ----

  private setPerson(next: Person | null): void {
    const id = next?.id ?? null;
    if (this.known && id === (this.person?.id ?? null)) return;
    const first = !this.known;
    this.known = true;
    this.reattach = null;
    this.gen++;
    this.person = next ? { id: next.id, email: next.email } : null;
    this.records = {};
    this.question = null;
    this.unsent = 0;
    let draftCleared = this.draftCleared;
    this.draftCleared = false;
    if (next) {
      // S3-4: a person other than the one signed in on this tab since the last "Sign out" press clears the notebook.
      const last = sessionGet(this.win, TAB_PERSON_KEY);
      if (last !== null && last !== next.id) {
        sessionSet(this.win, DRAFT_KEY, null);
        draftCleared = true;
      }
      sessionSet(this.win, TAB_PERSON_KEY, next.id);
      // Another person's unsaved records are deleted, never handed on (AC-32).
      this.key.update((k) => (k.pending && k.pending.user !== next.id ? { ...k, pending: null } : k));
      void this.link?.api?.touch(next.id).catch(() => undefined);
      this.load();
      if (!this.merged.has(next.id)) {
        this.merged.add(next.id);
        this.merge(next.id);
      } else {
        // The same person again in this page load (their session ended without a "Sign out" press): what still waits
        // under their id is sent, without asking again (R6.1-3 c).
        void this.send(next.id, this.gen);
      }
    } else {
      this.status = 'ready';
    }
    for (const resolve of this.waiting.splice(0)) resolve();
    this.notifyQuestion();
    for (const listener of [...this.personListeners]) listener(draftCleared, first);
    this.notifyProgress();
  }

  private load(): void {
    const api = this.link?.api;
    const user = this.person?.id;
    if (!api || !user) return;
    const gen = this.gen;
    const cut = this.cut;
    this.status = 'loading';
    this.notifyProgress();
    api.solves(user).then(
      (rows) => {
        if (gen !== this.gen || cut !== this.cut) return;
        let loaded: Progress = {};
        for (const row of rows) if (IDS.has(row.case_id)) loaded = withSolve(loaded, row.case_id, row);
        this.records = mergeProgress(loaded, this.records);
        this.status = 'ready';
        this.notifyProgress();
      },
      () => {
        if (gen !== this.gen || cut !== this.cut) return;
        this.status = 'error';
        this.notifyProgress();
      },
    );
  }

  private merge(user: string): void {
    // Rewritten at once, so a record the page finds invalid is dropped from the key (AC-32).
    const k = this.key.update((key) => ({ ...key }));
    const asked = k.declined[declinedTag(user)] ?? [];
    const guestIds = Object.keys(k.solves);
    if (guestIds.some((id) => !asked.includes(id))) this.question = { user, count: guestIds.length };
    void this.send(user, this.gen);
  }

  /** Sends this person's claimed records one at a time, while they stay signed in. */
  private async send(user: string, gen: number): Promise<void> {
    if (this.sending.has(gen)) return;
    this.sending.add(gen);
    // While it sends, the message's "Try again" is unavailable (AC-57).
    this.notifyQuestion();
    const tried = new Set<string>();
    const cut = this.cut;
    /** What is left of this person's claimed records once every one was tried (AC-57's N). */
    let left = 0;
    try {
      for (;;) {
        // The person changed, or deleted their progress: nothing more is sent.
        if (gen !== this.gen || cut !== this.cut) return;
        const pending = this.key.read().pending;
        if (!pending || pending.user !== user) return;
        const id = Object.keys(pending.solves)
          .sort()
          .find((i) => !tried.has(i));
        if (id === undefined) {
          left = Object.keys(pending.solves).length;
          return;
        }
        tried.add(id);
        const api = this.link?.api;
        if (!api) return;
        const answer = await this.track(api.record(user, id, pending.solves[id]));
        // The person changed meanwhile: their records were deleted then, and this answer is not the new person's.
        if (gen !== this.gen) return;
        if (answer.ok || answer.invalid) this.key.update((key) => withoutPending(key, user, id));
        // Not shown once "Delete my progress" has started: the deletion, which waited for this answer, removes it; if
        // the deletion fails, it is shown then (R6.2-3).
        if (answer.ok) {
          if (cut === this.cut) this.apply(answer.row);
          else if (this.deletingGen === gen) this.heldBack.push(answer.row);
        }
      }
    } finally {
      this.sending.delete(gen);
      // A send that "Delete my progress" cut short leaves 0 here: the deletion, which ends after it, sets the count.
      if (gen === this.gen) this.setUnsent(left);
    }
  }

  private setUnsent(n: number): void {
    this.unsent = n;
    this.notifyQuestion();
  }

  /** Keeps a `record_solve` request in `inflight` until it answers. */
  private track<T>(request: Promise<T>): Promise<T> {
    this.inflight.add(request);
    const done = () => void this.inflight.delete(request);
    request.then(done, done);
    return request;
  }

  private apply(row: SolveRow): void {
    if (!IDS.has(row.case_id)) return;
    this.records = withSolve(this.records, row.case_id, row);
    this.notifyProgress();
  }

  private notifyProgress(): void {
    for (const listener of [...this.progressListeners]) listener();
  }

  private notifyQuestion(): void {
    for (const listener of [...this.questionListeners]) listener();
  }
}

function withoutPending(key: StoredKey, user: string, id: string): StoredKey {
  if (!key.pending || key.pending.user !== user || !(id in key.pending.solves)) return key;
  const solves = { ...key.pending.solves };
  delete solves[id];
  return { ...key, pending: Object.keys(solves).length ? { user, solves } : null };
}

/**
 * Loads the sign-in module and connects it (main.ts). When the module does not arrive (a lost connection, or a deploy
 * that removed the old chunk), or does not start, the account is told, and its "Try again" calls this again (R5.1-1).
 * The top bar then says so where the sign-in buttons go, with a "Try again" of its own (AC-43): the bar is never left
 * empty with no word of why. While the module loads again, that button stays, marked unavailable with `aria-disabled`.
 */
export function connectSignIn(
  account: Pick<Account, 'attach' | 'linkFailed' | 'retryLink'>,
  load: () => Promise<{ startSignIn(slot: HTMLElement): AuthLink }>,
  slot: HTMLElement,
): void {
  const doc = slot.ownerDocument;
  const again = doc.createElement('button');
  again.type = 'button';
  again.className = 'secondary small';
  again.textContent = ACCOUNT_TEXT.tryAgain;
  again.addEventListener('click', () => {
    if (again.getAttribute('aria-disabled') !== 'true') account.retryLink();
  });
  const said = doc.createElement('p');
  said.className = 'signin-failed';
  said.setAttribute('data-testid', 'signin-failed');
  said.append(SIGNIN_FAILED, ' ', again);
  const start = (): void => {
    if (said.isConnected) again.setAttribute('aria-disabled', 'true');
    load()
      .then(({ startSignIn }) => {
        const hadFocus = slot.contains(doc.activeElement);
        void account.attach(startSignIn(slot));
        if (hadFocus) focusFirstButton(slot, again);
      })
      .catch(() => {
        again.removeAttribute('aria-disabled');
        if (!said.isConnected) slot.replaceChildren(said);
        account.linkFailed(start);
      });
  };
  start();
}

/**
 * Moves the focus to the first sign-in button once there is one (D-80, R6.1-2 a). The template draws its buttons only
 * when the sign-in library answers, after `startSignIn` has returned, and draws them again at its second answer
 * (`getSession`, then the first auth event): each draw removes the button that had the focus, the first one the bar's
 * "Try again". So the watch follows the draws, and puts the focus on the first button each time it was lost to the
 * page's start. It never takes the focus from where the person has moved it, and it ends at the person's first press
 * or tap outside the bar, and when the tab is hidden: the template draws the bar again at every later auth event (a
 * return to the tab among them), and those draws are not the watch's (R6.2-2). It never scrolls the page.
 */
function focusFirstButton(slot: HTMLElement, again: HTMLElement): void {
  const doc = slot.ownerDocument;
  /** False once the person has moved the focus out of the bar: the watch ends. */
  const follow = (): boolean => {
    const active = doc.activeElement;
    if (active && active !== doc.body && !slot.contains(active)) return false;
    const first = [...slot.querySelectorAll<HTMLElement>('button')].find((b) => b !== again);
    if (first && !slot.contains(active)) first.focus({ preventScroll: true });
    return true;
  };
  if (!follow()) return;
  const watch = new MutationObserver(() => {
    if (!follow()) end();
  });
  const outside = (e: Event) => {
    if (!(e.target instanceof Node && slot.contains(e.target))) end();
  };
  const hidden = () => {
    if (doc.visibilityState === 'hidden') end();
  };
  function end() {
    watch.disconnect();
    doc.removeEventListener('pointerdown', outside, true);
    doc.removeEventListener('keydown', outside, true);
    doc.removeEventListener('visibilitychange', hidden);
  }
  watch.observe(slot, { childList: true, subtree: true });
  doc.addEventListener('pointerdown', outside, true);
  doc.addEventListener('keydown', outside, true);
  doc.addEventListener('visibilitychange', hidden);
}

/** A signed-out account for pages and tests without the sign-in library. */
export function guestAccount(win: Window, key: LocalKey): Account {
  return new Account(win, key, { known: true });
}


/**
 * The two presses the template's panel gives no callback for (SPEC, "A note for Builder"): "Sign out" and "Sign in
 * with Google". A capture-phase listener on the sign-in element runs before the button's own handler.
 */
export function watchPresses(slot: HTMLElement, account: Pick<Account, 'signedIn' | 'signOutPressed'>, win: Window): () => void {
  const onClick = (e: Event) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    if (target.closest('.hw-signin-signout') && account.signedIn()) account.signOutPressed();
    else if (target.closest('.hw-signin-google')) keepRoute(win);
  };
  slot.addEventListener('click', onClick, true);
  return () => slot.removeEventListener('click', onClick, true);
}
