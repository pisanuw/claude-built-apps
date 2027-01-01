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
import { BackendError, type Backend, type Card, type Mark, type Partner, type Status, type TitlePage } from '../app/backend';
import { codeFromHash, forgetCode, freshHeld, inviteLink, keepCode, keptCode, normalizeCode, type HeldCode, type KeyStore } from '../core/invite';
import { acceptText, APP_NAME, PROMISE, RATINGS, ratingLabel, SKIP_LABEL, T } from '../core/words';
import type { Media, TitleItem } from '../core/title';

export type Route = 'home' | 'rate' | 'card' | 'lists' | 'pair' | 'about';
const ROUTES: Route[] = ['rate', 'card', 'lists', 'pair', 'about'];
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
}

interface GridState {
  items: TitleItem[];
  taps: Set<string>;
  /** Unmarked titles read but not yet shown. */
  buffer: TitleItem[];
  shown: Set<string>;
  nextPage: number;
  exhausted: boolean;
  /** 'down': TMDB's list could not be read; 'error': the database refused or could not be reached. */
  state: 'idle' | 'loading' | 'ok' | 'down' | 'error';
  busy: boolean;
  message: string;
}

interface CardState {
  queue: Card[];
  waiting: number;
  state: 'idle' | 'loading' | 'ok' | 'error';
  busy: boolean;
  message: string;
  undo: Card[];
  /** Bumped by every press and Undo: a queue read begun before it is dropped. */
  version: number;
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
}

const keyOf = (t: { media: Media; id: number }) => `${t.media}:${t.id}`;
/** The same partner: the same name and the same time of joining (a name alone can be shared, or "your partner"). */
const samePartner = (a: Partner | null | undefined, b: Partner | null | undefined) => (a?.name ?? null) === (b?.name ?? null) && (a?.since ?? null) === (b?.since ?? null);
const kindWord = (k: Media) => (k === 'movie' ? 'Films' : 'Series');

function freshGrid(): GridState {
  return { items: [], taps: new Set(), buffer: [], shown: new Set(), nextPage: 1, exhausted: false, state: 'idle', busy: false, message: '' };
}
function freshLiked(filter: Media | null = null): LikedState {
  return { filter, items: [], more: false, state: 'idle', busy: false, partner: null };
}
function freshCard(): CardState {
  return { queue: [], waiting: 0, state: 'idle', busy: false, message: '', undo: [], version: 0 };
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
    this.takeInviteFromHash();
    this.route = this.routeFromHash(w.location.hash);
    const onHash = () => this.onHash();
    const onFocus = () => this.onFocus();
    const onVisible = () => {
      if (w.document.visibilityState === 'visible') this.onFocus();
    };
    w.addEventListener('hashchange', onHash);
    w.addEventListener('focus', onFocus);
    w.document.addEventListener('visibilitychange', onVisible);
    this.stops.push(() => {
      w.removeEventListener('hashchange', onHash);
      w.removeEventListener('focus', onFocus);
      w.document.removeEventListener('visibilitychange', onVisible);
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
    // A code held in memory (storage blocked) stays across the first sign-in answer and a sign-in from nobody, for its
    // hour; a sign-out or another person drops it (R1.1-5). With storage working, only the stored code counts (R1.2-2).
    if (before) this.held = null;
    this.reset();
    this.person = p;
    if (!p) {
      // a sign-out (not the first answer of a page that was never signed in) clears the invitation code held
      if (before) this.forget();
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

  /** Drops everything of the person shown. */
  private reset(): void {
    this.gen += 1;
    this.status = null;
    this.statusState = 'idle';
    this.grid = { movie: freshGrid(), tv: freshGrid() };
    this.card = { movie: freshCard(), tv: freshCard() };
    this.liked = freshLiked();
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

  private async loadStatus(quiet = false): Promise<void> {
    const t = this.ticket();
    if (!t || !this.d.backend) return;
    if (!quiet) {
      this.statusState = 'loading';
      this.render();
    }
    try {
      const r = await this.d.backend.rpc<Status>('my_status');
      if (!this.still(t)) return;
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
    } catch {
      if (!this.still(t)) return;
      if (!quiet) {
        this.statusState = 'error';
        this.render();
      }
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
  }

  /** Loads what the route shows, when it has not been loaded yet; Both liked is read again every time (R1.1-1). */
  private loadRoute(): void {
    if (!this.status?.member) return;
    if (this.route === 'rate' && this.grid[this.kind].state === 'idle') void this.loadGrid(this.kind);
    if ((this.route === 'card' || this.route === 'rate') && this.card[this.kind].state === 'idle') void this.loadCard(this.kind);
    if (this.route === 'lists') void this.loadLiked(false);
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
    // worked on copies and kept only when the screen has loaded: a failed load skips nothing (R1.1-4)
    const got: TitleItem[] = g.buffer.slice(0, GRID_SIZE);
    const buffer = g.buffer.slice(GRID_SIZE);
    const shown = new Set(g.shown);
    let nextPage = g.nextPage;
    let exhausted = g.exhausted;
    let step: 'titles' | 'marks' = 'titles';
    try {
      let tries = 0;
      while (got.length < GRID_SIZE && !exhausted && tries < (got.length ? GRID_PAGE_TRIES : GRID_RUN_PAGES)) {
        tries += 1;
        step = 'titles';
        const page: TitlePage = await this.d.backend.titles(kind, nextPage);
        if (!this.still(t)) return;
        nextPage += 1;
        if (!page.more) exhausted = true;
        // a title listed twice (on one page, or on two as the list moves) is asked about and shown once
        const fresh: TitleItem[] = [];
        for (const x of page.items) {
          if (x.media !== kind || shown.has(keyOf(x))) continue;
          shown.add(keyOf(x));
          fresh.push(x);
        }
        step = 'marks';
        const marked = await this.marked(fresh, t);
        if (!this.still(t)) return;
        for (const x of fresh) {
          if (marked.has(keyOf(x))) continue;
          if (got.length < GRID_SIZE) got.push(x);
          else buffer.push(x);
        }
      }
      Object.assign(g, { items: got, buffer, shown, nextPage, exhausted, taps: new Set(), state: 'ok' });
    } catch {
      if (!this.still(t)) return;
      g.state = step === 'titles' ? 'down' : 'error';
    }
    this.render();
  }

  /** The keys among `items` the person already has a mark on (my_marks, 200 keys a call). */
  private async marked(items: TitleItem[], t: { me: string; gen: number }): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < items.length; i += 200) {
      const keys = items.slice(i, i + 200).map((x) => ({ media: x.media, id: x.id }));
      const r = await this.d.backend!.rpc<{ me: string; marks: Mark[] }>('my_marks', { p_keys: keys });
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      for (const m of r.marks) out.add(keyOf(m));
    }
    return out;
  }

  private toggle(kind: Media, item: TitleItem): void {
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
    const items = g.items.map((x) => ({ media: x.media, id: x.id, seen: g.taps.has(keyOf(x)), title: x }));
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
      const r = await this.d.backend.rpc<{ me: string; items: (Card & { episodes: number | null })[]; waiting: number }>('next_to_rate', { p_media: kind, p_limit: 20 });
      if (!this.still(t) || c.version !== version) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      c.queue = r.items;
      c.waiting = r.waiting;
      c.state = 'ok';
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
    if (!t || !this.d.backend || c.busy || !current) return;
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
    if (!t || !this.d.backend || c.busy || !last) return;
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
      const r = await this.d.backend.rpc<{ me: string; items: LikedItem[]; more: boolean; partner: Partner | null }>('both_liked', { p_media: filter, p_offset: more ? l.items.length : 0, p_limit: 60, p_language: null });
      if (!this.still(t) || this.liked !== l || l.filter !== filter) return;
      if (!r.ok || r.me !== t.me) throw new BackendError('server');
      // a page of "Show more" computed with another partner than the first page is not added to it: the list starts
      // again, after the status is read again
      if (more && !samePartner(l.partner, r.partner)) {
        this.liked = freshLiked(filter);
        this.render();
        void this.loadStatus(true);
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
    this.render();
    // the list and the status name different partners: one of them is older; read the status again, which reads the
    // list again after it (loadRoute), until both agree; meanwhile the list is not drawn
    if (l.state === 'ok' && !samePartner(l.partner, this.status?.partner)) void this.loadStatus(true);
  }

  private setFilter(f: Media | null): void {
    this.liked = freshLiked(f);
    void this.loadLiked(false);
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
      const current = this.route === r || (r === 'rate' && this.route === 'card');
      return h('a', { href: `#/${r}`, class: 'nav-link', 'aria-current': current ? 'page' : null }, label);
    };
    return [link('rate', 'Rate'), link('lists', 'Lists'), link('pair', 'Pair'), link('about', 'About')];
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
    out.push(this.aboutLink());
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
    if (p.message) out.push(h('p', { class: 'error', role: 'alert' }, p.message));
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
    return [h('h1', {}, this.route === 'card' ? 'Rate what you have seen' : 'Tap what you have seen'), this.kindTabs(pick), modes, ...(this.route === 'card' ? this.cardView(k) : this.gridView(k))];
  }

  private gridView(kind: Media): Child[] {
    const g = this.grid[kind];
    if (g.state === 'down' || g.state === 'error')
      return [h('p', { class: 'error', role: 'alert' }, g.state === 'down' ? T.filmInfoDown : T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-grid', onclick: () => { g.state = 'idle'; void this.loadGrid(kind); } }, T.tryAgain)];
    if (g.state === 'loading' || g.state === 'idle')
      return [h('p', { class: 'muted', role: 'status' }, `Loading ${kind === 'movie' ? 'films' : 'series'} from the 1990s`), h('ul', { class: 'grid', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, () => h('li', { class: 'poster placeholder' })))];
    if (!g.items.length && g.exhausted) return [h('p', {}, T.noMoreTitles)];
    if (!g.items.length)
      return [h('p', { role: 'status' }, T.allMarkedSoFar), h('button', { type: 'button', class: 'button primary', 'data-key': 'look-further', onclick: () => { g.state = 'idle'; void this.loadGrid(kind); } }, T.lookFurther)];
    const seen = g.items.filter((x) => g.taps.has(keyOf(x))).length;
    return [
      h('p', { class: 'muted' }, `${kindWord(kind)} from the 1990s, most voted first. Tap each one you have seen, then press Next.`),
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
    const undoButton = c.undo.length ? h('button', { type: 'button', class: 'button quiet', 'data-key': 'undo', onclick: () => void this.undo(kind) }, 'Undo') : null;
    if (c.state === 'error') return [h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-card', onclick: () => { c.state = 'idle'; void this.loadCard(kind); } }, T.tryAgain)];
    if (c.state !== 'ok') return [h('div', { class: 'rating-card placeholder', role: 'status' }, T.loading)];
    const current = c.queue[0];
    if (!current) return [h('p', {}, T.nothingWaiting), h('div', { class: 'row' }, h('a', { href: '#/rate', class: 'button' }, 'Tap titles'), undoButton)];
    return [
      h('p', { class: 'muted', role: 'status' }, `${c.waiting} of your titles waiting`),
      h('article', { class: 'rating-card', 'aria-labelledby': 'card-name' },
        posterImage(current.poster, false, true),
        h('div', { class: 'card-body' },
          h('h2', { id: 'card-name' }, current.name ?? 'A title whose name is not stored yet'),
          current.year ? h('p', { class: 'muted' }, String(current.year)) : null,
          h('div', { class: 'stub-half', 'aria-label': 'Your half of the stub' }, h('span', { class: 'stub-label' }, 'Your half: what did you think?')),
          h('div', { class: 'rate-buttons' },
            ...RATINGS.map((r) => h('button', { type: 'button', class: 'button rate', 'data-key': `rate-${r.value}`, 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.press(kind, r.value) }, r.label)),
            h('button', { type: 'button', class: 'button rate quiet', 'data-key': 'rate-skip', 'aria-disabled': c.busy ? 'true' : null, onclick: () => void this.press(kind, null) }, SKIP_LABEL)),
          h('div', { class: 'row' }, undoButton))),
      c.message ? h('p', { class: 'error', role: 'alert' }, c.message) : null,
    ];
  }

  private likedScreen(): Child[] {
    const s = this.status!;
    const l = this.liked;
    const filters = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show films, series or both' },
      ...([['Both', null], ['Films', 'movie'], ['Series', 'tv']] as [string, Media | null][]).map(([label, f]) =>
        h('button', { type: 'button', class: 'tab', 'data-key': `filter-${label}`, 'aria-pressed': String(l.filter === f), onclick: () => this.setFilter(f) }, label)));
    const out: Child[] = [h('h1', {}, 'Both liked'), filters];
    if (!s.partner) {
      out.push(h('p', {}, s.starter ? T.inviteFirst : 'You are not paired with anyone now.'));
      if (s.starter) out.push(h('button', { type: 'button', class: 'button primary', 'data-key': 'to-invite', onclick: () => this.go('pair') }, T.invite));
      return out;
    }
    if (l.state === 'error') return [...out, h('p', { class: 'error', role: 'alert' }, T.listError), h('button', { type: 'button', class: 'button', 'data-key': 'retry-liked', onclick: () => { l.state = 'idle'; void this.loadLiked(false); } }, T.tryAgain)];
    if (l.state !== 'ok' || !l.partner || !samePartner(l.partner, s.partner)) return [...out, h('ul', { class: 'stubs', 'aria-hidden': 'true' }, ...Array.from({ length: 3 }, () => h('li', { class: 'stub placeholder' })))];
    if (!l.items.length) return [...out, h('p', {}, T.nothingYet)];
    const name = l.partner.name;
    out.push(h('ul', { class: 'stubs' }, ...l.items.map((x) => stub(x.name ?? 'A title whose name is not stored yet', x.year, x.mine, name, x.theirs))));
    if (l.more) out.push(h('button', { type: 'button', class: 'button', 'data-key': 'more', 'aria-disabled': l.busy ? 'true' : null, onclick: () => void this.loadLiked(true) }, 'Show more'));
    return out;
  }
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
