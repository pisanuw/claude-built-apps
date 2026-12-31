/**
 * The page (SPEC US-5, AC-16; milestone 2, AC-21 to AC-27): sign in, make a group (a Warm-up season with one open
 * puzzle), the join code and the invite link, join with a nickname and the 13 or older box (the join confirmation
 * shows each season's AI-use policy), the group page with its settings in words and its seasons, the season page, the
 * season setup (src/ui/setup.ts), your own input, check an answer, the stage-2 reveal, the closed and not-yet-open
 * pages, and the group's players with their stages solved. Milestone 3 (AC-29 to AC-39): the streak board on the
 * season page with the share link and CSV, the shared board, remove a player, leave a group, "New code", export and
 * delete my data, the purge after sign-in and when an organiser opens a group, the admin panel and three events.
 *
 * Routes live after `#` so no code is ever in the path or the query (SPEC section 6): `#/`, `#/join/<code>`,
 * `#/g/<group>`, `#/g/<group>/season/<season>`, `#/g/<group>/season/<season>/setup` and
 * `#/g/<group>/season/<season>/p/<position>`, `#/s/<share code>` (no sign-in needed), `#/admin` and `#/privacy` (AC-50,
 * no sign-in needed, nothing read from the network).
 *
 * A change of person (S2-5): everything read for the last person is dropped with the view (codes, roster, input,
 * results), a preparePool still running stops before its next batch, and a reply that arrives after the change is
 * thrown away (every async step checks the generation it started in). A sign-in event for the same person (the
 * library repeats SIGNED_IN when the tab becomes visible) changes nothing.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { ABOUT, CODE_MESSAGES, messageFor, PRIVACY, TEXT } from '../core/messages';
import { cleanNickname } from '../core/nickname';
import { cleanName } from '../core/text';
import { preparePool } from '../core/pool';
import { leaveConfirm, leaveWaitSentence, opensOnSentence, playersSentence, purgedSentence, removeConfirm, retentionSentence, solvedOnSentence } from '../core/messages';
import { policySentence } from '../core/policy';
import { browserZone, currentZoneName, formatDateInZone, sortedZones, formatInZone, phaseOf, puzzleStateText, seasonStateText, zoneList } from '../core/zones';
import { puzzleByKey } from '../engine';
import { ApiError, type Api, type GroupRow, type Player, type Refusal, type SeasonPuzzleRow, type SeasonRow, type SolveRow } from '../lib/api';
import { showAdmin } from './admin';
import { showShared } from './board';
import type { Ctx } from './context';
import { h, paragraphs } from './dom';
import { topUp } from './inputs';
import { aboutPage, shortIntro } from './about';
import { plainStatement, policyBlock } from './parts';
import { showSeason } from './season';
import { clearPending, forgetPreviews, showSetup } from './setup';

export interface Person {
  id: string;
  email: string | null;
}

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  /** sessionStorage lists its keys, so a change of person can remove the last person's records (TR-tps-7). */
  readonly length?: number;
  key?(i: number): string | null;
}

export interface AppDeps {
  /** Calls back with the signed-in person now and on every change; null when nobody is signed in. */
  onPerson(cb: (p: Person | null) => void): void;
  apiFor(p: Person): Api;
  /** Mounts the template's sign-in controls; null in a build without the Supabase values. */
  mountSignIn: ((el: HTMLElement) => void) | null;
  /** Per-tab storage for a join code typed before signing in (sessionStorage). */
  storage?: KeyStore | null;
  random?: (a: Uint32Array) => Uint32Array;
  copy?: (text: string) => Promise<void>;
  download?: (name: string, text: string) => void;
  zones?: () => string[];
  defaultZone?: () => string;
  now?: () => number;
  /** The Data API with no person, for the shared board a visitor opens without signing in (AC-32). */
  publicApi?: Api | null;
  /** Asks the person to confirm a step that cannot be undone (AC-34, AC-36); the browser's own dialog by default. */
  confirm?: (text: string) => boolean;
  /** The platform's first-party analytics (`window.hintwise.track`), sent with no property at all (AC-39). */
  track?: (name: 'group_created' | 'group_joined' | 'stage_solved') => void;
}

/** `window.hintwise.track` when the deploy's analytics script has defined it; nothing otherwise. */
function defaultTrack(name: string): void {
  try {
    (window as unknown as { hintwise?: { track?: (n: string) => void } }).hintwise?.track?.(name);
  } catch {
    /* analytics never breaks the page */
  }
}

export const PENDING_CODE = 'term-puzzle-season.joinCode';

export type Route =
  | { name: 'home'; code: string | null }
  | { name: 'group'; groupId: string }
  | { name: 'season'; groupId: string; seasonId: string }
  | { name: 'setup'; groupId: string; seasonId: string }
  | { name: 'puzzle'; groupId: string; seasonId: string; position: number }
  | { name: 'shared'; code: string }
  | { name: 'admin' }
  | { name: 'privacy' }
  | { name: 'about' };

const ID = '[0-9a-f-]{36}';

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '');
  // Only the join route is decoded, and a malformed escape there is no route (review R1.1-3): the page goes home.
  let m = /^\/join\/(.{1,120})$/.exec(path);
  if (m) {
    let code: string;
    try {
      code = decodeURIComponent(m[1]);
    } catch {
      return { name: 'home', code: null };
    }
    return /^[A-Za-z0-9 -]{1,40}$/.test(code) ? { name: 'home', code } : { name: 'home', code: null };
  }
  m = new RegExp(`^/g/(${ID})$`).exec(path);
  if (m) return { name: 'group', groupId: m[1] };
  // A share code is never decoded or shown; the database answers no_such_share for any text that is not one (AC-32).
  m = /^\/s\/([^/]{1,100})$/.exec(path);
  if (m) return { name: 'shared', code: m[1] };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/privacy') return { name: 'privacy' };
  if (path === '/about') return { name: 'about' };
  m = new RegExp(`^/g/(${ID})/season/(${ID})(/setup)?$`).exec(path);
  if (m) return { name: m[3] ? 'setup' : 'season', groupId: m[1], seasonId: m[2] };
  m = new RegExp(`^/g/(${ID})/season/(${ID})/p/([1-9][0-9]?)$`).exec(path);
  if (m) return { name: 'puzzle', groupId: m[1], seasonId: m[2], position: Number(m[3]) };
  return { name: 'home', code: null };
}

export function inviteLink(code: string, loc: { origin: string; pathname: string } = location): string {
  return `${loc.origin}${loc.pathname}#/join/${code}`;
}

/** The shared board's address: the code after `#`, never in the path or the query (AC-32, AC-39). */
export function shareLink(code: string, loc: { origin: string; pathname: string } = location): string {
  return `${loc.origin}${loc.pathname}#/s/${code}`;
}

export function fileNameFor(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'puzzle';
  return `${slug}-input.txt`;
}

function defaultDownload(name: string, text: string): void {
  const type = name.endsWith('.csv') ? 'text/csv' : name.endsWith('.json') ? 'application/json' : 'text/plain';
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function isRefusal(x: { ok: boolean }): x is Refusal {
  return x.ok === false;
}

/** A sentence for a thrown error: a mapped code where there is one, else the general one. */
function errorSentence(e: unknown): string {
  return e instanceof ApiError && e.code !== 'network' ? messageFor(e.code) : CODE_MESSAGES.network;
}

export function mountApp(root: HTMLElement, deps: AppDeps): { destroy(): void } {
  const storage = deps.storage ?? null;
  const copy = deps.copy ?? ((t: string) => navigator.clipboard.writeText(t));
  const download = deps.download ?? defaultDownload;
  const zones = deps.zones ?? zoneList;
  const defaultZone = deps.defaultZone ?? browserZone;
  const now = deps.now ?? (() => Date.now());
  const confirmStep = deps.confirm ?? ((t: string) => window.confirm(t));
  const track = deps.track ?? defaultTrack;

  let person: Person | null | undefined; // undefined: not known yet
  let api: Api | null = null;
  let personGen = 0;
  let viewGen = 0;

  const signin = h('div', { id: 'signin', role: 'region', 'aria-label': 'Account' });
  // The app's name is the page's h1 on every screen but the About page, whose h1 is its own title (D-125): there the
  // name is the same link in a plain block, so the page keeps one h1.
  const siteName = (tag: 'h1' | 'div') => h(tag, { class: 'site-name' }, h('a', { href: '#/', class: 'home-link' }, 'Term Puzzle Season'));
  let nameEl: HTMLElement = siteName('h1');
  const header = h('header', { class: 'top-bar' }, nameEl, h('div', { class: 'top-actions' }, h('hw-theme-toggle' as 'div'), signin));
  const nameAs = (tag: 'h1' | 'div') => {
    if (nameEl.tagName.toLowerCase() === tag) return;
    const next = siteName(tag);
    nameEl.replaceWith(next);
    nameEl = next;
  };
  const main = h('main', { id: 'main' });
  // Below the page and above the deploy's footer: the privacy page, from every screen (AC-50). It is hidden while a
  // screen says only that it is loading, and shown with the screen, so it never jumps down the page as the screen is
  // drawn (a layout shift: AC-54).
  const links = h('nav', { class: 'page-links', 'aria-label': 'About this app', hidden: true }, h('a', { href: '#/about' }, ABOUT.footerLink), h('a', { href: '#/privacy' }, 'Privacy'));
  root.replaceChildren(header, main, links);
  if (deps.mountSignIn) deps.mountSignIn(signin);
  else signin.append(h('p', { class: 'hint' }, TEXT.noSignIn));

  const store = {
    get: () => {
      try {
        return storage?.getItem(PENDING_CODE) ?? null;
      } catch {
        return null;
      }
    },
    set: (v: string) => {
      try {
        storage?.setItem(PENDING_CODE, v);
      } catch {
        /* blocked storage: the code stays in the box */
      }
    },
    clear: () => {
      try {
        storage?.removeItem(PENDING_CODE);
      } catch {
        /* nothing to clear */
      }
    },
  };

  /** True while the view started at `v` is still the one on screen (same person, same route). */
  const live = (v: number) => v === viewGen;
  /** The sign-in's housekeeping calls, run once the first screen after the sign-in is drawn. */
  let afterFirstScreen: (() => void) | null = null;
  const show = (...nodes: (Node | string)[]) => {
    main.replaceChildren(...nodes);
    links.hidden = nodes.length === 1 && nodes[0] instanceof HTMLElement && nodes[0].getAttribute('role') === 'status';
    if (!links.hidden && afterFirstScreen) {
      const run = afterFirstScreen;
      afterFirstScreen = null;
      run();
    }
  };
  const go = (hash: string) => {
    if (location.hash === hash) render();
    else location.hash = hash;
  };
  const retry = (sentence: string, again: () => void) => {
    const b = h('button', { type: 'button' }, 'Try again');
    b.addEventListener('click', again);
    return h('div', { class: 'error-state' }, h('p', { role: 'alert' }, sentence), b);
  };
  const ctx: Ctx = {
    live,
    show,
    go,
    render: () => render(),
    retry,
    personId: () => person?.id ?? null,
    personGen: () => personGen,
    now,
    zones,
    random: deps.random,
    storage,
    board: { download, copy, shareLink: (code: string) => shareLink(code) },
  };
  /** Shown once on the group page right after a join (AC-26): the nickname and each season's AI-use policy. */
  let joined: { groupId: string; nickname: string; seasons: { name: string; ai_policy: string | null; ai_note: string | null }[] } | null = null;
  /** A sentence for the group page's next drawing: the outcome of the last "Try again" (review R1.2-4). */
  let groupSaid: { groupId: string; text: string } | null = null;
  /** A sentence for the home page's next drawing, in "Your data": the outcome of "Delete my data" (review R3.1-4). */
  let homeSaid: string | null = null;
  /**
   * What the database said of each season puzzle in this view: open or closed (AC-23, AC-25; D-35 as amended). For a
   * player who holds an input it decides the view, whatever the device's clock says; the clock is used only where the
   * database has said nothing (a one-stage puzzle not yet answered).
   */
  const dbPhase = new Map<string, 'open' | 'closed'>();

  function render(): void {
    viewGen += 1;
    const v = viewGen;
    const about = parseRoute(location.hash).name === 'about';
    nameAs(about ? 'div' : 'h1');
    document.title = about ? ABOUT.title : 'Term Puzzle Season';
    // The privacy and About pages need no person and no network (AC-50, D-125): drawn at once, signed in or not.
    if (parseRoute(location.hash).name === 'privacy') {
      showPrivacy();
      return;
    }
    if (about) {
      show(...aboutPage(TEXT.promise));
      return;
    }
    if (person === undefined) {
      show(h('p', { role: 'status' }, TEXT.loading));
      return;
    }
    const route = parseRoute(location.hash);
    if (route.name === 'home' && route.code) store.set(route.code);
    if (route.name === 'shared') {
      // Signed in or not: the shared board is the one page a visitor may open (AC-32).
      const a = api ?? deps.publicApi ?? null;
      if (a) void showShared(ctx, v, a, route.code);
      else show(h('p', { role: 'alert' }, TEXT.badLink));
      return;
    }
    if (route.name === 'admin' && (!person || !api)) {
      show(h('h2', {}, TEXT.notFound));
      return;
    }
    if (!person || !api) {
      showSignedOut(route.name === 'home' ? route.code : null);
      return;
    }
    if (route.name === 'group') void showGroup(v, api, route.groupId);
    else if (route.name === 'season') void showSeason(ctx, v, api, route.groupId, route.seasonId);
    else if (route.name === 'setup') void showSetup(ctx, v, api, route.groupId, route.seasonId);
    else if (route.name === 'puzzle') void showPuzzle(v, api, route);
    else if (route.name === 'admin') void showAdmin(ctx, v, api);
    else void showHome(v, api, (route.name === 'home' ? route.code : null) ?? store.get());
  }

  // ---- privacy ---------------------------------------------------------------------------------------------------

  function showPrivacy(): void {
    const nodes: Node[] = [h('h2', {}, 'Privacy')];
    for (const section of PRIVACY) {
      const id = `privacy-${section.heading.toLowerCase().replace(/[^a-z]+/g, '-')}`;
      nodes.push(h('section', { 'aria-labelledby': id }, h('h3', { id }, section.heading), h('ul', { class: 'privacy' }, ...section.lines.map((l) => h('li', {}, l)))));
    }
    nodes.push(h('p', {}, h('a', { href: '#/' }, 'Back to the home page')));
    show(...nodes);
  }

  // ---- signed out -------------------------------------------------------------------------------------------------

  function showSignedOut(code: string | null): void {
    const input = h('input', { id: 'pending-code', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'pending-hint', value: code ?? store.get() ?? '' });
    input.addEventListener('input', () => (input.value.trim() ? store.set(input.value.trim()) : store.clear()));
    const join = h('section', { 'aria-labelledby': 'join-heading' }, h('h2', { id: 'join-heading' }, 'Join a group'), h('label', { for: 'pending-code' }, 'Join code'), input, h('p', { id: 'pending-hint', class: 'hint' }, TEXT.codeKept));
    // The short introduction for a new visitor, with its link to the About page (D-124, D-125). A visitor who came with a
    // code (an invite link, or one typed before Google's round trip) sees the join box first; anyone else reads the
    // introduction first and finds the box after it.
    const intro = shortIntro();
    const first = input.value.trim() ? [join, intro] : [intro, join];
    show(h('p', { class: 'promise' }, TEXT.promise), h('p', { class: 'lead' }, TEXT.signedOut), ...first);
  }

  // ---- home ------------------------------------------------------------------------------------------------------

  async function showHome(v: number, a: Api, code: string | null): Promise<void> {
    show(h('p', { role: 'status' }, TEXT.loadingGroups));
    let mine: Awaited<ReturnType<Api['myGroups']>>;
    try {
      mine = await a.myGroups();
    } catch {
      if (live(v)) show(retry(TEXT.groupsFailed, render));
      return;
    }
    if (!live(v)) return;
    const said = homeSaid;
    homeSaid = null;
    const nodes: Node[] = [];
    if (mine.groups.length === 0) nodes.push(h('p', { class: 'lead' }, TEXT.noGroups));
    else {
      const list = h('ul', { class: 'groups' });
      for (const g of mine.groups) {
        const member = mine.members.find((m) => m.group_id === g.id);
        const role = g.user_id === person?.id ? (member ? `you run it; you play as ${member.nickname}` : 'you run it') : `you play as ${member?.nickname ?? ''}`;
        list.append(h('li', {}, h('a', { href: `#/g/${g.id}` }, g.name), h('span', { class: 'role' }, ` (${role})`)));
      }
      nodes.push(h('section', { 'aria-labelledby': 'groups-heading' }, h('h2', { id: 'groups-heading' }, 'Your groups'), list));
    }
    nodes.push(makeForm(v, a), joinForm(v, a, code), dataBlock(v, a));
    show(...nodes);
    // Said once the page is drawn, into the live region the person reads (review R3.1-4).
    if (said) main.querySelector('#data-status')?.replaceChildren(said);
    // The admin panel's link, for an admin only (AC-38); the page itself asks the database again.
    void a.isAdmin().then(
      (yes) => {
        if (yes && live(v)) main.append(h('p', { class: 'admin-link' }, h('a', { href: '#/admin' }, 'Admin panel')));
      },
      () => undefined,
    );
  }

  /** "Export my data" and "Delete my data" (AC-35, AC-36), with what account deletion also takes (TR-tps-4). */
  function dataBlock(v: number, a: Api): HTMLElement {
    const status = h('p', { id: 'data-status', role: 'status', 'aria-live': 'polite' });
    const exportB = h('button', { type: 'button', id: 'export-data' }, 'Export my data');
    const deleteB = h('button', { type: 'button', id: 'delete-data' }, 'Delete my data');
    exportB.addEventListener('click', () => {
      exportB.disabled = true;
      status.textContent = TEXT.exporting;
      void (async () => {
        try {
          const r = await a.exportMyData();
          if (!live(v)) return;
          if (isRefusal(r)) status.textContent = messageFor(r.code);
          else {
            download('term-puzzle-season-my-data.json', `${JSON.stringify(r, null, 2)}\n`);
            status.textContent = TEXT.exported;
          }
        } catch {
          if (live(v)) status.textContent = TEXT.dataFailed;
        }
        exportB.disabled = false;
      })();
    });
    deleteB.addEventListener('click', () => {
      if (!confirmStep(TEXT.deleteDataConfirm)) return;
      deleteB.disabled = true;
      void (async () => {
        try {
          const r = await a.deleteMyData();
          if (!live(v)) return;
          if (isRefusal(r)) {
            status.textContent = r.code === 'wait' ? leaveWaitSentence('delete', r.retry_at) : messageFor(r.code);
            deleteB.disabled = false;
            return;
          }
          groupSaid = null;
          joined = null;
          homeSaid = TEXT.dataDeleted;
          render();
        } catch {
          if (!live(v)) return;
          status.textContent = TEXT.dataFailed;
          deleteB.disabled = false;
        }
      })();
    });
    return h(
      'section',
      { 'aria-labelledby': 'data-heading', class: 'your-data' },
      h('h2', { id: 'data-heading' }, 'Your data'),
      h('p', { class: 'hint' }, 'Download everything this app keeps for you, or delete it.'),
      h('div', { class: 'actions' }, exportB, deleteB),
      h('p', { class: 'hint' }, TEXT.deleteDataConfirm),
      h('p', { class: 'hint' }, TEXT.deleteAccountNote),
      status,
    );
  }

  function makeForm(v: number, a: Api): HTMLElement {
    const name = h('input', { id: 'make-name', type: 'text', maxlength: limits.groupNameMax, required: true, autocomplete: 'off' });
    const zone = h('select', { id: 'make-zone' });
    // Every zone once, under its current name (AC-60), whatever names the list or the device gave.
    const here = currentZoneName(defaultZone());
    for (const z of sortedZones(zones())) zone.append(h('option', { value: z, selected: z === here }, z));
    const ok = h('input', { id: 'make-age', type: 'checkbox' });
    const button = h('button', { type: 'submit', class: 'primary' }, 'Make the group');
    const status = h('p', { id: 'make-status', role: 'status', 'aria-live': 'polite' });
    const form = h(
      'form',
      { 'aria-labelledby': 'make-heading', novalidate: true },
      h('h2', { id: 'make-heading' }, 'Make a group'),
      h('label', { for: 'make-name' }, 'Group name'),
      name,
      h('label', { for: 'make-zone' }, 'Time zone'),
      zone,
      h('div', { class: 'check' }, ok, h('label', { for: 'make-age' }, 'I am 13 or older and I run this group')),
      button,
      status,
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      // The database's rule, checked first (D-27): trimmed of White_Space, not blank, at most 60 characters.
      const clean = cleanName(name.value, limits.groupNameMax);
      if (clean === null) {
        status.textContent = messageFor('bad_name');
        return;
      }
      void (async () => {
        button.disabled = true;
        status.textContent = TEXT.loading;
        try {
          // The zone under its current name (AC-60 (d)), whatever list the select was built from.
          const r = await a.createGroup(clean, currentZoneName(zone.value), ok.checked);
          if (!live(v)) return;
          if (isRefusal(r)) {
            status.textContent = messageFor(r.code, r.retry_at);
            button.disabled = false;
            return;
          }
          track('group_created');
          status.textContent = TEXT.preparing;
          const pg = personGen;
          await preparePool({ id: r.season_puzzle_id, puzzle_key: 'p01', stages: 2 }, limits.poolFirstCount, 0, {
            insert: (rows) => a.insertPool(rows),
            random: deps.random,
            stillCurrent: () => pg === personGen,
          });
          if (live(v)) go(`#/g/${r.group_id}`);
        } catch (err) {
          if (!live(v)) return;
          status.textContent = errorSentence(err);
          button.disabled = false;
        }
      })();
    });
    return form;
  }

  function joinForm(v: number, a: Api, code: string | null): HTMLElement {
    const codeBox = h('input', { id: 'join-code', type: 'text', autocomplete: 'off', spellcheck: 'false', value: code ?? '' });
    const nick = h('input', { id: 'join-nickname', type: 'text', maxlength: 40, autocomplete: 'nickname', 'aria-describedby': 'join-nick-hint' });
    const ok = h('input', { id: 'join-age', type: 'checkbox' });
    const button = h('button', { type: 'submit', class: 'primary' }, 'Join the group');
    const status = h('p', { id: 'join-status', role: 'status', 'aria-live': 'polite' });
    codeBox.addEventListener('input', () => (codeBox.value.trim() ? store.set(codeBox.value.trim()) : store.clear()));
    const form = h(
      'form',
      { 'aria-labelledby': 'join-heading', novalidate: true },
      h('h2', { id: 'join-heading' }, 'Join a group'),
      h('label', { for: 'join-code' }, 'Join code'),
      codeBox,
      h('label', { for: 'join-nickname' }, 'Nickname'),
      nick,
      h('p', { id: 'join-nick-hint', class: 'hint' }, 'Your group sees this name, never your email.'),
      h('div', { class: 'check' }, ok, h('label', { for: 'join-age' }, 'I am 13 or older')),
      button,
      status,
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!ok.checked) {
        status.textContent = messageFor('age_not_confirmed');
        return;
      }
      const nickname = cleanNickname(nick.value);
      if (nickname === null) {
        status.textContent = messageFor('bad_nickname');
        return;
      }
      void (async () => {
        button.disabled = true;
        status.textContent = TEXT.loading;
        try {
          const r = await a.joinGroup(codeBox.value, nickname, ok.checked);
          if (!live(v)) return;
          if (isRefusal(r)) {
            status.textContent = messageFor(r.code, r.retry_at);
            button.disabled = false;
            return;
          }
          store.clear();
          if (!(r as { already?: boolean }).already) track('group_joined');
          joined = { groupId: r.group_id, nickname: r.nickname, seasons: r.seasons ?? [] };
          go(`#/g/${r.group_id}`);
        } catch (err) {
          if (!live(v)) return;
          status.textContent = errorSentence(err);
          button.disabled = false;
        }
      })();
    });
    return form;
  }

  // ---- group -----------------------------------------------------------------------------------------------------

  async function loadGroup(a: Api, groupId: string): Promise<{ group: GroupRow; seasons: SeasonRow[]; puzzles: SeasonPuzzleRow[] } | null> {
    // The group and its seasons side by side (row level security gives a stranger neither), then the puzzles (AC-54).
    const [group, seasons] = await Promise.all([a.group(groupId), a.seasons(groupId)]);
    if (!group) return null;
    const puzzles = await a.puzzles(seasons.map((s) => s.id));
    return { group, seasons, puzzles };
  }

  function puzzleState(p: SeasonPuzzleRow, tz: string): string {
    return puzzleStateText(p, tz, now());
  }

  async function showGroup(v: number, a: Api, groupId: string): Promise<void> {
    show(h('p', { role: 'status' }, TEXT.loadingGroup));
    const welcome = joined?.groupId === groupId ? joined : null;
    joined = null;
    const said = groupSaid?.groupId === groupId ? groupSaid.text : '';
    groupSaid = null;
    try {
      // Read side by side where nothing depends on another reply, so the page is drawn after three round trips (AC-54).
      const [first, seasonsFirst] = await Promise.all([a.group(groupId), a.seasons(groupId)]);
      if (!live(v)) return;
      if (!first) {
        show(h('p', { role: 'alert' }, messageFor('not_member')), h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
        return;
      }
      // An organiser opening a group runs the retention clean-up (AC-37), beside the read of the puzzles (a purge leaves
      // the puzzles), and the page is read again when it deleted something.
      const [puzzlesFirst, purged] = await Promise.all([a.puzzles(seasonsFirst.map((s) => s.id)), first.user_id === person?.id ? a.purgeExpired().catch(() => null) : Promise.resolve(null)]);
      if (!live(v)) return;
      let loaded = { group: first, seasons: seasonsFirst, puzzles: puzzlesFirst };
      if (purged && !isRefusal(purged) && purged.groups > 0) loaded = (await loadGroup(a, groupId)) ?? loaded;
      if (!live(v)) return;
      const { group, seasons, puzzles } = loaded;
      const organiser = group.user_id === person?.id;
      // S2-6: the organiser's page reads how many inputs each puzzle that is open or still to open has.
      const pending = organiser ? puzzles.filter((p) => p.kind === 'library' && Date.parse(p.close_at) > now()) : [];
      const [progress, code, statuses] = await Promise.all([
        a.groupProgress(groupId),
        organiser ? a.joinCodeOf(groupId) : Promise.resolve(null),
        Promise.all(pending.map(async (p) => ({ p, s: await a.poolStatus(p.id) }))),
      ]);
      if (!live(v)) return;

      const nodes: Node[] = [h('h2', {}, group.name)];
      if (welcome) nodes.push(joinedBlock(welcome));
      nodes.push(h('p', { class: 'role' }, organiser ? 'You run this group.' : 'You play in this group.'));
      nodes.push(h('p', { class: 'settings' }, `${retentionSentence(group.retention_days)} ${playersSentence(group.max_players)}`));
      // AC-37: the purge note while no season has a puzzle open or still to open; the join is offered again once one has.
      const finished = group.purged_at !== null && !puzzles.some((p) => Date.parse(p.close_at) > now());
      if (finished) nodes.push(h('p', { class: 'purged' }, purgedSentence(formatDateInZone(group.purged_at as string, group.tz))));
      else if (organiser && code && !isRefusal(code)) nodes.push(codeBlock(v, a, group, code.join_code));
      const notReady = statuses.filter(({ s }) => !isRefusal(s) && s.total < group.max_players);
      if (notReady.length > 0) nodes.push(notReadyBlock(v, a, group, notReady.map(({ p }) => p), said));

      const seasonsBox = h('section', { 'aria-labelledby': 'seasons-heading' }, h('h3', { id: 'seasons-heading' }, 'Seasons'));
      // Newest first (AC-27): the seasons are read in that order.
      for (const s of seasons) {
        const own = puzzles.filter((x) => x.season_id === s.id);
        const list = h('ul', { class: 'puzzles' });
        for (const p of own) list.append(h('li', {}, h('a', { href: `#/g/${group.id}/season/${s.id}/p/${p.position}` }, p.title), h('span', { class: 'when' }, ` ${puzzleState(p, group.tz)}`)));
        seasonsBox.append(
          h(
            'div',
            { class: 'season', 'aria-labelledby': `season-${s.id}`, role: 'group' },
            h('h4', { id: `season-${s.id}` }, h('a', { href: `#/g/${group.id}/season/${s.id}` }, s.name)),
            h('p', { class: 'season-state' }, seasonStateText(own, group.tz, now())),
            h('p', { class: 'hint' }, `${policySentence(s.ai_policy)} ${s.show_times ? 'When each player solved is shown.' : 'When each player solved is not shown.'}`),
            own.length > 0 ? list : h('p', {}, TEXT.noPuzzlesYet),
            organiser ? h('p', {}, h('a', { href: `#/g/${group.id}/season/${s.id}/setup` }, `Set up ${s.name}`)) : null,
          ),
        );
      }
      if (organiser) seasonsBox.append(anotherSeason(v, a, group, seasons));
      nodes.push(seasonsBox);

      const players = h('section', { 'aria-labelledby': 'players-heading' }, h('h3', { id: 'players-heading' }, 'Players'));
      if (isRefusal(progress)) players.append(h('p', { role: 'alert' }, messageFor(progress.code)));
      else if (progress.players.length === 0) players.append(h('p', {}, TEXT.noPlayers));
      else {
        const list = h('ul', { class: 'players' });
        for (const p of progress.players)
          list.append(h('li', {}, h('span', { class: 'nick' }, p.nickname), `: ${p.stages_solved} ${p.stages_solved === 1 ? 'stage' : 'stages'} solved`, organiser ? removeButton(v, a, p) : null));
        players.append(list);
      }
      nodes.push(players);
      if (!organiser) nodes.push(leaveBlock(v, a, group));
      nodes.push(h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
      show(...nodes);
    } catch {
      if (live(v)) show(retry(TEXT.groupFailed, render));
    }
  }

  /** The join confirmation (AC-26): who you play as, and what each season says about AI help. */
  function joinedBlock(w: NonNullable<typeof joined>): HTMLElement {
    const box = h('section', { class: 'joined', 'aria-labelledby': 'joined-heading' }, h('h3', { id: 'joined-heading' }, `You joined as ${w.nickname}.`));
    for (const s of w.seasons) box.append(h('h4', {}, s.name), policyBlock(s));
    return box;
  }

  /** "Start another season" (AC-27): the newest season's cadence and policy, no puzzles; the database allows 5. */
  function anotherSeason(v: number, a: Api, group: GroupRow, seasons: SeasonRow[]): HTMLElement {
    const status = h('p', { id: 'another-status', role: 'status', 'aria-live': 'polite' });
    const button = h('button', { type: 'button', id: 'another-season' }, 'Start another season');
    button.addEventListener('click', () => {
      const from = seasons[0];
      button.disabled = true;
      status.textContent = TEXT.starting;
      void (async () => {
        try {
          const id = await a.insertSeason({ group_id: group.id, name: `Season ${seasons.length + 1}`, cadence: from?.cadence ?? 'daily', ai_policy: from?.ai_policy ?? null, ai_note: from?.ai_note ?? null });
          if (live(v)) go(`#/g/${group.id}/season/${id}/setup`);
        } catch (err) {
          if (!live(v)) return;
          status.textContent = errorSentence(err);
          button.disabled = false;
        }
      })();
    });
    return h('div', { class: 'another' }, button, status);
  }

  /** "Remove" beside a player, for the organiser, after a confirmation that says what is lost (AC-34). */
  function removeButton(v: number, a: Api, p: Player): HTMLElement {
    const b = h('button', { type: 'button', class: 'remove', 'aria-label': `Remove ${p.nickname}` }, 'Remove');
    b.addEventListener('click', () => {
      if (!confirmStep(removeConfirm(p.nickname))) return;
      b.disabled = true;
      void (async () => {
        try {
          const r = await a.removeMember(p.member_id);
          if (!live(v)) return;
          if (isRefusal(r)) {
            b.disabled = false;
            b.after(h('span', { role: 'alert' }, ` ${messageFor(r.code)}`));
            return;
          }
          render();
        } catch (err) {
          if (!live(v)) return;
          b.disabled = false;
          b.after(h('span', { role: 'alert' }, ` ${errorSentence(err)}`));
        }
      })();
    });
    return b;
  }

  /** "Leave this group", for a player, after their own confirmation (AC-34). */
  function leaveBlock(v: number, a: Api, group: GroupRow): HTMLElement {
    const status = h('p', { id: 'leave-status', role: 'status', 'aria-live': 'polite' });
    const b = h('button', { type: 'button', id: 'leave-group' }, 'Leave this group');
    b.addEventListener('click', () => {
      if (!confirmStep(leaveConfirm(group.name))) return;
      b.disabled = true;
      void (async () => {
        try {
          const r = await a.leaveGroup(group.id);
          if (!live(v)) return;
          if (isRefusal(r)) {
            status.textContent = r.code === 'wait' ? leaveWaitSentence('leave', r.retry_at) : messageFor(r.code);
            b.disabled = false;
            return;
          }
          go('#/');
        } catch (err) {
          if (!live(v)) return;
          status.textContent = errorSentence(err);
          b.disabled = false;
        }
      })();
    });
    return h('div', { class: 'leave' }, b, status);
  }

  function codeBlock(v: number, a: Api, group: GroupRow, code: string): HTMLElement {
    const status = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' });
    const copyButton = (label: string, text: () => string) => {
      const b = h('button', { type: 'button' }, label);
      b.addEventListener('click', () => {
        copy(text()).then(
          () => (status.textContent = TEXT.copied),
          () => (status.textContent = TEXT.copyFailed),
        );
      });
      return b;
    };
    // "New code" (AC-34): the organiser's only way to change the code; every member stays.
    let current = code;
    const value = h('code', { id: 'join-code-value' }, code);
    const fresh = h('button', { type: 'button', id: 'new-code', 'aria-describedby': 'new-code-hint' }, 'New code');
    fresh.addEventListener('click', () => {
      fresh.disabled = true;
      void (async () => {
        try {
          const r = await a.newJoinCode(group.id);
          if (!live(v)) return;
          if (isRefusal(r)) status.textContent = messageFor(r.code);
          else {
            current = r.join_code;
            value.textContent = current;
            status.textContent = `New code: ${current}. ${TEXT.newCodeHint}`;
          }
        } catch (err) {
          if (live(v)) status.textContent = errorSentence(err);
        }
        fresh.disabled = false;
      })();
    });
    return h(
      'section',
      { 'aria-labelledby': 'code-heading', class: 'code-block' },
      h('h3', { id: 'code-heading' }, 'Join code'),
      h('p', {}, value),
      h('div', { class: 'actions' }, copyButton('Copy code', () => current), copyButton('Copy invite link', () => inviteLink(current)), fresh),
      h('p', { id: 'new-code-hint', class: 'hint' }, TEXT.newCodeHint),
      status,
    );
  }

  function notReadyBlock(v: number, a: Api, group: GroupRow, puzzles: SeasonPuzzleRow[], said: string): HTMLElement {
    const status = h('p', { role: 'status', 'aria-live': 'polite' }, said);
    const button = h('button', { type: 'button' }, 'Try again');
    button.addEventListener('click', () => {
      void (async () => {
        button.disabled = true;
        status.textContent = TEXT.preparing;
        const pg = personGen;
        // Each puzzle's row and count are read again on every click (reviews R1.1-2 and R1.2-2, D-10).
        const r = await topUp(a, puzzles.map((p) => p.id), group.max_players, () => pg === personGen, deps.random);
        // The group page is drawn again from pool_status; a failure says so in the state's status line (review R1.2-4).
        if (!live(v)) return;
        if (r.failed) groupSaid = { groupId: group.id, text: TEXT.retryFailed };
        render();
      })();
    });
    return h('div', { class: 'not-ready' }, h('p', { role: 'alert' }, TEXT.notReady), button, status);
  }

  // ---- puzzle ----------------------------------------------------------------------------------------------------

  async function showPuzzle(v: number, a: Api, route: Extract<Route, { name: 'puzzle' }>): Promise<void> {
    show(h('p', { role: 'status' }, TEXT.loadingPuzzle));
    try {
      // The group, its seasons and this season's puzzles side by side (AC-54); a stranger gets none of them.
      const [group, seasons, seasonPuzzles] = await Promise.all([a.group(route.groupId), a.seasons(route.groupId), a.puzzles([route.seasonId])]);
      if (!live(v)) return;
      const loaded = group ? { group, seasons } : null;
      const sp = seasonPuzzles.find((p) => p.season_id === route.seasonId && p.position === route.position);
      const season = loaded?.seasons.find((s) => s.id === route.seasonId);
      if (!loaded || !sp || !season) {
        show(h('p', { role: 'alert' }, messageFor('not_member')), h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
        return;
      }
      const tz = loaded.group.tz;
      // A fresh view asks the database again; its "closed" holds only until the page is drawn anew.
      dbPhase.delete(sp.id);
      const assigned = await a.assignInput(sp.id);
      // The solves, the database's word on open or closed, and an own puzzle's statement, side by side (AC-54).
      const [solves, said, st] = isRefusal(assigned)
        ? [[], null, null]
        : await Promise.all([a.solvesOf([sp.id]), askPhase(a, sp), sp.kind === 'upload' ? a.puzzleStatement(sp.id) : Promise.resolve(null)]);
      if (!live(v)) return;
      // Only the view on screen records what the database said (review R2.2-8).
      if (said) dbPhase.set(sp.id, said);
      const back = h('p', {}, h('a', { href: `#/g/${loaded.group.id}/season/${season.id}` }, `Back to ${season.name}`), ' · ', h('a', { href: `#/g/${loaded.group.id}` }, `Back to ${loaded.group.name}`));
      const heading = h('h2', {}, sp.title);
      // AC-26: the season's policy above the statement on every puzzle page.
      const policy = policyBlock(season);
      if (isRefusal(assigned)) {
        // The organiser who has not joined as a player is told what is true, with the way to join (review R1.1-6).
        if (assigned.code === 'not_member' && loaded.group.user_id === person?.id) {
          const code = await a.joinCodeOf(loaded.group.id);
          if (!live(v)) return;
          const join = isRefusal(code) ? null : h('p', {}, h('a', { href: `#/join/${code.join_code}` }, 'Join as a player'));
          show(heading, policy, h('p', { class: 'refusal' }, TEXT.organiserNotPlayer), ...(join ? [join] : []), back);
          return;
        }
        // AC-23: a puzzle that has not opened shows when it opens, and nothing else of it. AC-25: closed, no input.
        const sentence = assigned.code === 'not_open' ? opensOnSentence(formatInZone(sp.open_at, tz)) : assigned.code === 'closed' ? TEXT.closedPuzzle : messageFor(assigned.code, assigned.retry_at);
        show(heading, policy, h('p', { role: 'alert', class: 'refusal' }, sentence), back);
        return;
      }
      const library = puzzleByKey(sp.puzzle_key);
      const input = assigned.kind === 'seed' ? (puzzleByKey(assigned.puzzle_key)?.generate(assigned.seed).input ?? '') : assigned.input;
      // An organiser's own puzzle has one statement, read through puzzle_statement once it has opened (AC-46, D-98).
      let shared: string | null = null;
      if (sp.kind === 'upload' && st) {
        if (isRefusal(st)) throw new Error(st.code);
        shared = st.statement ?? '';
      }
      const view = h('div', { class: 'puzzle' });
      // One polite live region for the whole page, kept across redraws, so the stage-2 reveal is spoken (AC-24).
      const result = h('p', { id: 'answer-result', class: 'result', role: 'status', 'aria-live': 'polite' });
      const when = h('p', { class: 'when puzzle-when' });
      show(heading, policy, when, view, result, back);
      drawStage(v, a, sp, tz, view, result, { stages: library ? library.stages.map((s) => s.statement) : [], shared }, input, solves);
    } catch {
      if (live(v)) show(retry(TEXT.puzzleFailed, render));
    }
  }

  /**
   * Asks the database whether a puzzle the player holds an input for is open (D-56, which replaces D-45's question
   * through `record_answer`): `puzzle_phase` of migration 0002 reads the stored times against the database's now() and
   * writes nothing, for a one-stage puzzle as for a two-stage one (review R2.2-2's residue). A failed question, or an
   * answer of "not open" (the organiser moved the opening after the input was handed out), leaves the page's clock to
   * draw until the first answer, which the database judges.
   */
  async function askPhase(a: Api, sp: SeasonPuzzleRow): Promise<'open' | 'closed' | null> {
    try {
      const r = await a.puzzlePhase(sp.id);
      if (isRefusal(r) || r.phase === 'not_open') return null;
      return r.phase;
    } catch {
      return null;
    }
  }

  /** Open or closed for a player who holds an input: the database's word where it gave one, else the page's clock. */
  function isClosed(sp: SeasonPuzzleRow): boolean {
    const said = dbPhase.get(sp.id);
    return said ? said === 'closed' : phaseOf(sp, now()) === 'closed';
  }

  /** A library puzzle's statement of each stage, or an organiser's own puzzle's one statement (`shared`). */
  interface Statements {
    stages: string[];
    shared: string | null;
  }

  function drawStage(v: number, a: Api, sp: SeasonPuzzleRow, tz: string, view: HTMLElement, result: HTMLElement, statements: Statements, input: string, solves: SolveRow[], announced = false): void {
    const solved = solves.map((s) => s.stage);
    const stage = solved.includes(1) ? 2 : 1;
    const done = solved.includes(1) && (sp.stages < 2 || solved.includes(2));
    const closed = isClosed(sp);
    // The line under the title follows the same decision as the view (acceptance/m2.md, For Builder 1).
    const when = document.querySelector('main p.puzzle-when');
    if (when) {
      const said = dbPhase.get(sp.id);
      when.textContent = closed ? `Closed ${formatDateInZone(sp.close_at, tz)}` : said === 'open' ? `Open until ${formatInZone(sp.close_at, tz)}` : puzzleState(sp, tz);
    }
    const nodes: Node[] = [];
    // After a `closed` answer the live region already says it; the view does not say it a second time (review R2.1-4).
    if (closed && !announced) nodes.push(h('p', { class: 'refusal closed' }, TEXT.closedPuzzle));
    if (statements.shared !== null) {
      // An own puzzle: its statement as plain text, always shown, then the heading of the stage to answer (AC-46).
      nodes.push(plainStatement(statements.shared, 'puzzle-statement'));
      if (!closed && !done) nodes.push(h('h3', { id: 'stage-heading', tabindex: -1 }, `Stage ${stage}`));
    }
    // The statements of the stages this player has reached; a closed puzzle keeps them to read again.
    const texts = statements.stages;
    const shown = closed || done ? texts.slice(0, Math.min(sp.stages, solved.includes(1) ? 2 : 1)) : [texts[stage - 1]];
    shown.forEach((text, i) => {
      if (!text) return;
      const n = closed || done ? i + 1 : stage;
      nodes.push(h('h3', { id: n === stage && !closed && !done ? 'stage-heading' : `stage-${n}-heading`, tabindex: -1 }, `Stage ${n}`), ...paragraphs(text));
    });
    const box = h('textarea', { id: 'puzzle-input', readonly: true, rows: 6, spellcheck: 'false', class: 'input-text' });
    box.value = input;
    const copyStatus = h('span', { class: 'hint', role: 'status' });
    const copyB = h('button', { type: 'button' }, 'Copy');
    copyB.addEventListener('click', () => {
      copy(input).then(
        () => (copyStatus.textContent = TEXT.copied),
        () => (copyStatus.textContent = TEXT.copyFailed),
      );
    });
    const dl = h('button', { type: 'button' }, 'Download');
    dl.addEventListener('click', () => download(fileNameFor(sp.title), input));
    nodes.push(h('section', { 'aria-labelledby': 'input-heading', class: 'input-block' }, h('h3', { id: 'input-heading' }, h('label', { for: 'puzzle-input' }, 'Your input')), box, h('div', { class: 'actions' }, copyB, dl, copyStatus)));
    if (closed) {
      // AC-25: the player's own result, and no answer box at all.
      const mine = [1, 2].map((n) => solves.find((s) => s.stage === n)).filter((s): s is SolveRow => !!s);
      if (mine.length === 0) nodes.push(h('p', { class: 'own-result' }, TEXT.notSolved));
      for (const s of mine) nodes.push(h('p', { class: 'own-result' }, solvedOnSentence(s.stage, formatInZone(s.solved_at, tz))));
      view.replaceChildren(...nodes);
      return;
    }
    if (done) {
      nodes.push(h('p', { class: 'done' }, sp.stages < 2 ? TEXT.puzzleDone : TEXT.bothDone));
      view.replaceChildren(...nodes);
      return;
    }
    const answer = h('input', { id: 'answer', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'answer-result' });
    const check = h('button', { type: 'submit', class: 'primary' }, 'Check');
    const form = h('form', { class: 'answer-form', novalidate: true }, h('label', { for: 'answer' }, `Your answer for stage ${stage}`), h('div', { class: 'answer-row' }, answer, check));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (check.disabled) return;
      void (async () => {
        check.disabled = true;
        check.textContent = TEXT.checking;
        result.textContent = TEXT.checking;
        try {
          const r = await a.recordAnswer(sp.id, stage, answer.value);
          if (!live(v)) return;
          if (isRefusal(r)) {
            result.textContent = r.code === 'closed' ? TEXT.closedPuzzle : messageFor(r.code, r.retry_at);
            if (r.code === 'already_solved') {
              // Solved on another device since this page read the solves (review R2.2-2): read them again and draw the
              // stage the player is on.
              const fresh = await a.solvesOf([sp.id]);
              if (!live(v)) return;
              drawStage(v, a, sp, tz, view, result, statements, input, fresh);
              document.getElementById('stage-heading')?.focus();
              return;
            }
            if (r.code === 'closed') {
              // The database's clock decides (AC-25): the page draws the closed puzzle, whatever its own clock says.
              dbPhase.set(sp.id, 'closed');
              drawStage(v, a, sp, tz, view, result, statements, input, solves, true);
              return;
            }
          } else if (r.correct) {
            track('stage_solved');
            const after = [...solves, { season_puzzle_id: sp.id, stage, solved_at: new Date(now()).toISOString() }];
            drawStage(v, a, sp, tz, view, result, statements, input, after);
            // AC-24: the reveal is spoken by the live region and the focus moves to the stage-2 heading.
            result.textContent = stage === 1 ? (sp.stages >= 2 ? TEXT.stage2Open : TEXT.oneStageDone) : TEXT.correct2;
            if (stage === 1 && sp.stages >= 2) document.getElementById('stage-heading')?.focus();
            return;
          } else result.textContent = TEXT.wrong;
        } catch (err) {
          if (!live(v)) return;
          result.textContent = errorSentence(err);
        }
        check.disabled = false;
        check.textContent = 'Check';
      })();
    });
    nodes.push(form);
    view.replaceChildren(...nodes);
  }

  // ---- wiring ----------------------------------------------------------------------------------------------------

  const onHash = () => render();
  window.addEventListener('hashchange', onHash);
  deps.onPerson((p) => {
    if (person !== undefined && (p?.id ?? null) === (person?.id ?? null)) return; // the same person again: nothing changes
    const before = person;
    personGen += 1;
    person = p;
    api = p ? deps.apiFor(p) : null;
    main.replaceChildren();
    dbPhase.clear();
    // Nothing read or typed for the last person reaches the next (S2-5; m2 top-tier recheck, TR-tps-7).
    joined = null;
    groupSaid = null;
    homeSaid = null;
    clearPending(storage, p?.id ?? null);
    // The pairs kept for "Preview as a player" are the last person's file (AC-49, D-97).
    forgetPreviews();
    if (before) {
      // The last person's code and route are theirs (a group id is in it); a code typed while signed out waits for
      // the sign-in instead.
      store.clear();
      if (location.hash && location.hash !== '#/') history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
    }
    // After each sign-in, the visit is counted and the retention clean-up runs (AC-37, so a schedule that does not
    // register costs a delay only). Both wait until the first screen is drawn, so they do not delay it (AC-54).
    afterFirstScreen = api
      ? ((a: Api) => () => {
          void a.touchVisit().catch(() => undefined);
          void a.purgeExpired().catch(() => undefined);
        })(api)
      : null;
    render();
  });
  render();
  return {
    destroy() {
      window.removeEventListener('hashchange', onHash);
      viewGen += 1;
      personGen += 1;
    },
  };
}
