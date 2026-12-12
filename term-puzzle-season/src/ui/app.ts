/**
 * The page of milestone 1 (SPEC US-5, AC-16): sign in, make a group (a Warm-up season with one open puzzle), the join
 * code and the invite link, join with a nickname and the 13 or older box, your own input, check an answer, and the
 * group's players with their stages solved.
 *
 * Routes live after `#` so no code is ever in the path or the query (SPEC section 6): `#/`, `#/join/<code>`,
 * `#/g/<group>`, `#/g/<group>/season/<season>/p/<position>`.
 *
 * A change of person (S2-5): everything read for the last person is dropped with the view (codes, roster, input,
 * results), a preparePool still running stops before its next batch, and a reply that arrives after the change is
 * thrown away (every async step checks the generation it started in). A sign-in event for the same person (the
 * library repeats SIGNED_IN when the tab becomes visible) changes nothing.
 */
import limits from '../core/limits.json' with { type: 'json' };
import { CODE_MESSAGES, messageFor, TEXT } from '../core/messages';
import { cleanNickname } from '../core/nickname';
import { cleanName } from '../core/text';
import { preparePool } from '../core/pool';
import { browserZone, formatInZone, zoneList } from '../core/zones';
import { puzzleByKey } from '../engine';
import { ApiError, type Api, type GroupRow, type Refusal, type SeasonPuzzleRow, type SeasonRow } from '../lib/api';
import { h, paragraphs } from './dom';

export interface Person {
  id: string;
  email: string | null;
}

export interface KeyStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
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
}

export const PENDING_CODE = 'term-puzzle-season.joinCode';

export type Route =
  | { name: 'home'; code: string | null }
  | { name: 'group'; groupId: string }
  | { name: 'puzzle'; groupId: string; seasonId: string; position: number };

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
  m = new RegExp(`^/g/(${ID})/season/(${ID})/p/([1-9][0-9]?)$`).exec(path);
  if (m) return { name: 'puzzle', groupId: m[1], seasonId: m[2], position: Number(m[3]) };
  return { name: 'home', code: null };
}

export function inviteLink(code: string, loc: { origin: string; pathname: string } = location): string {
  return `${loc.origin}${loc.pathname}#/join/${code}`;
}

export function fileNameFor(title: string): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'puzzle';
  return `${slug}-input.txt`;
}

function defaultDownload(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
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

  let person: Person | null | undefined; // undefined: not known yet
  let api: Api | null = null;
  let personGen = 0;
  let viewGen = 0;

  const signin = h('div', { id: 'signin', role: 'region', 'aria-label': 'Account' });
  const header = h('header', { class: 'top-bar' }, h('h1', {}, h('a', { href: '#/', class: 'home-link' }, 'Term Puzzle Season')), h('div', { class: 'top-actions' }, h('hw-theme-toggle' as 'div'), signin));
  const main = h('main', { id: 'main' });
  root.replaceChildren(header, main);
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
  const show = (...nodes: (Node | string)[]) => main.replaceChildren(...nodes);
  const go = (hash: string) => {
    if (location.hash === hash) render();
    else location.hash = hash;
  };
  const retry = (sentence: string, again: () => void) => {
    const b = h('button', { type: 'button' }, 'Try again');
    b.addEventListener('click', again);
    return h('div', { class: 'error-state' }, h('p', { role: 'alert' }, sentence), b);
  };

  function render(): void {
    viewGen += 1;
    const v = viewGen;
    if (person === undefined) {
      show(h('p', { role: 'status' }, TEXT.loading));
      return;
    }
    const route = parseRoute(location.hash);
    if (route.name === 'home' && route.code) store.set(route.code);
    if (!person || !api) {
      showSignedOut(route.name === 'home' ? route.code : null);
      return;
    }
    if (route.name === 'group') void showGroup(v, api, route.groupId);
    else if (route.name === 'puzzle') void showPuzzle(v, api, route);
    else void showHome(v, api, route.code ?? store.get());
  }

  // ---- signed out -------------------------------------------------------------------------------------------------

  function showSignedOut(code: string | null): void {
    const input = h('input', { id: 'pending-code', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'pending-hint', value: code ?? store.get() ?? '' });
    input.addEventListener('input', () => (input.value.trim() ? store.set(input.value.trim()) : store.clear()));
    show(
      h('p', { class: 'promise' }, TEXT.promise),
      h('p', { class: 'lead' }, TEXT.signedOut),
      h('section', { 'aria-labelledby': 'join-heading' }, h('h2', { id: 'join-heading' }, 'Join a group'), h('label', { for: 'pending-code' }, 'Join code'), input, h('p', { id: 'pending-hint', class: 'hint' }, TEXT.codeKept)),
    );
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
    nodes.push(makeForm(v, a), joinForm(v, a, code));
    show(...nodes);
  }

  function makeForm(v: number, a: Api): HTMLElement {
    const name = h('input', { id: 'make-name', type: 'text', maxlength: limits.groupNameMax, required: true, autocomplete: 'off' });
    const zone = h('select', { id: 'make-zone' });
    const here = defaultZone();
    for (const z of zones()) zone.append(h('option', { value: z, selected: z === here }, z));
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
          const r = await a.createGroup(clean, zone.value, ok.checked);
          if (!live(v)) return;
          if (isRefusal(r)) {
            status.textContent = messageFor(r.code, r.retry_at);
            button.disabled = false;
            return;
          }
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
    const group = await a.group(groupId);
    if (!group) return null;
    const seasons = await a.seasons(groupId);
    const puzzles = await a.puzzles(seasons.map((s) => s.id));
    return { group, seasons, puzzles };
  }

  function puzzleState(p: SeasonPuzzleRow, tz: string): string {
    const t = now();
    if (t < Date.parse(p.open_at)) return `Opens ${formatInZone(p.open_at, tz)}`;
    if (t < Date.parse(p.close_at)) return `Open until ${formatInZone(p.close_at, tz)}`;
    return `Closed ${formatInZone(p.close_at, tz)}`;
  }

  async function showGroup(v: number, a: Api, groupId: string): Promise<void> {
    show(h('p', { role: 'status' }, TEXT.loadingGroup));
    try {
      const loaded = await loadGroup(a, groupId);
      if (!live(v)) return;
      if (!loaded) {
        show(h('p', { role: 'alert' }, messageFor('not_member')), h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
        return;
      }
      const { group, seasons, puzzles } = loaded;
      const organiser = group.user_id === person?.id;
      const [progress, code] = await Promise.all([a.groupProgress(groupId), organiser ? a.joinCodeOf(groupId) : Promise.resolve(null)]);
      // S2-6: the organiser's page reads how many inputs each puzzle that is open or still to open has.
      const pending = organiser ? puzzles.filter((p) => p.kind === 'library' && Date.parse(p.close_at) > now()) : [];
      const statuses = await Promise.all(pending.map(async (p) => ({ p, s: await a.poolStatus(p.id) })));
      if (!live(v)) return;

      const nodes: Node[] = [h('h2', {}, group.name), h('p', { class: 'role' }, organiser ? 'You run this group.' : 'You play in this group.')];
      if (organiser && code && !isRefusal(code)) nodes.push(codeBlock(code.join_code));
      const notReady = statuses.filter(({ s }) => !isRefusal(s) && s.total < group.max_players);
      if (notReady.length > 0) nodes.push(notReadyBlock(v, a, group, notReady.map(({ p }) => p)));

      for (const s of seasons) {
        const list = h('ul', { class: 'puzzles' });
        for (const p of puzzles.filter((x) => x.season_id === s.id))
          list.append(h('li', {}, h('a', { href: `#/g/${group.id}/season/${s.id}/p/${p.position}` }, p.title), h('span', { class: 'when' }, ` ${puzzleState(p, group.tz)}`)));
        nodes.push(h('section', { 'aria-labelledby': `season-${s.id}` }, h('h3', { id: `season-${s.id}` }, s.name), list));
      }

      const players = h('section', { 'aria-labelledby': 'players-heading' }, h('h3', { id: 'players-heading' }, 'Players'));
      if (isRefusal(progress)) players.append(h('p', { role: 'alert' }, messageFor(progress.code)));
      else if (progress.players.length === 0) players.append(h('p', {}, TEXT.noPlayers));
      else {
        const list = h('ul', { class: 'players' });
        for (const p of progress.players) list.append(h('li', {}, h('span', { class: 'nick' }, p.nickname), `: ${p.stages_solved} ${p.stages_solved === 1 ? 'stage' : 'stages'} solved`));
        players.append(list);
      }
      nodes.push(players, h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
      show(...nodes);
    } catch {
      if (live(v)) show(retry(TEXT.groupFailed, render));
    }
  }

  function codeBlock(code: string): HTMLElement {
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
    return h(
      'section',
      { 'aria-labelledby': 'code-heading', class: 'code-block' },
      h('h3', { id: 'code-heading' }, 'Join code'),
      h('p', {}, h('code', { id: 'join-code-value' }, code)),
      h('div', { class: 'actions' }, copyButton('Copy code', () => code), copyButton('Copy invite link', () => inviteLink(code))),
      status,
    );
  }

  function notReadyBlock(v: number, a: Api, group: GroupRow, puzzles: SeasonPuzzleRow[]): HTMLElement {
    const status = h('p', { role: 'status', 'aria-live': 'polite' });
    const button = h('button', { type: 'button' }, 'Try again');
    button.addEventListener('click', () => {
      void (async () => {
        button.disabled = true;
        status.textContent = TEXT.preparing;
        const pg = personGen;
        try {
          // The count is read again on every click: a batch of the last try may have gone in (review R1.1-2, D-10).
          for (const p of puzzles) {
            const s = await a.poolStatus(p.id);
            if (isRefusal(s) || pg !== personGen) break;
            if (s.total < group.max_players) {
              await preparePool(p, group.max_players - s.total, s.total, { insert: (rows) => a.insertPool(rows), random: deps.random, stillCurrent: () => pg === personGen });
            }
          }
        } catch {
          /* drawn again below from pool_status, with the button back on */
        }
        // The group page is drawn again from pool_status: either the state is gone, or it shows with a working button.
        if (live(v)) render();
      })();
    });
    return h('div', { class: 'not-ready' }, h('p', { role: 'alert' }, TEXT.notReady), button, status);
  }

  // ---- puzzle ----------------------------------------------------------------------------------------------------

  async function showPuzzle(v: number, a: Api, route: Extract<Route, { name: 'puzzle' }>): Promise<void> {
    show(h('p', { role: 'status' }, TEXT.loading));
    try {
      const loaded = await loadGroup(a, route.groupId);
      if (!live(v)) return;
      const sp = loaded?.puzzles.find((p) => p.season_id === route.seasonId && p.position === route.position);
      if (!loaded || !sp) {
        show(h('p', { role: 'alert' }, messageFor('not_member')), h('p', {}, h('a', { href: '#/' }, 'Back to your groups')));
        return;
      }
      const assigned = await a.assignInput(sp.id);
      const solved = isRefusal(assigned) ? [] : await a.mySolves(sp.id);
      if (!live(v)) return;
      const back = h('p', {}, h('a', { href: `#/g/${loaded.group.id}` }, `Back to ${loaded.group.name}`));
      const heading = h('h2', {}, sp.title);
      if (isRefusal(assigned)) {
        // The organiser who has not joined as a player is told what is true, with the way to join (review R1.1-6).
        if (assigned.code === 'not_member' && loaded.group.user_id === person?.id) {
          const code = await a.joinCodeOf(loaded.group.id);
          if (!live(v)) return;
          const join = isRefusal(code) ? null : h('p', {}, h('a', { href: `#/join/${code.join_code}` }, 'Join as a player'));
          show(heading, h('p', { class: 'refusal' }, TEXT.organiserNotPlayer), ...(join ? [join] : []), back);
          return;
        }
        show(heading, h('p', { role: 'alert', class: 'refusal' }, messageFor(assigned.code, assigned.retry_at)), back);
        return;
      }
      const library = puzzleByKey(sp.puzzle_key);
      const input = assigned.kind === 'seed' ? (puzzleByKey(assigned.puzzle_key)?.generate(assigned.seed).input ?? '') : assigned.input;
      const view = h('div', { class: 'puzzle' });
      show(heading, h('p', { class: 'when' }, puzzleState(sp, loaded.group.tz)), view, back);
      drawStage(v, a, sp, view, library ? library.stages.map((s) => s.statement) : [], input, solved);
    } catch {
      if (live(v)) show(retry(TEXT.puzzleFailed, render));
    }
  }

  function drawStage(v: number, a: Api, sp: SeasonPuzzleRow, view: HTMLElement, statements: string[], input: string, solved: number[], said = ''): void {
    const stage = solved.includes(1) ? 2 : 1;
    const done = solved.includes(1) && (sp.stages < 2 || solved.includes(2));
    const nodes: Node[] = [];
    const result = h('p', { id: 'answer-result', class: 'result', role: 'status', 'aria-live': 'polite' }, said);
    if (!done) {
      nodes.push(h('h3', { id: 'stage-heading' }, `Stage ${stage}`), ...(statements[stage - 1] ? paragraphs(statements[stage - 1]) : []));
    }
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
    if (done) {
      nodes.push(result, h('p', { class: 'done' }, TEXT.bothDone));
      view.replaceChildren(...nodes);
      return;
    }
    const answer = h('input', { id: 'answer', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'answer-result' });
    const check = h('button', { type: 'submit', class: 'primary' }, 'Check');
    const form = h('form', { class: 'answer-form', novalidate: true }, h('label', { for: 'answer' }, `Your answer for stage ${stage}`), h('div', { class: 'answer-row' }, answer, check), result);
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
          if (isRefusal(r)) result.textContent = messageFor(r.code, r.retry_at);
          else if (r.correct) {
            drawStage(v, a, sp, view, statements, input, [...solved, stage], stage === 1 ? TEXT.correct1 : TEXT.correct2);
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
    if (before) {
      // The last person's code and route are theirs (a group id is in it); a code typed while signed out waits for
      // the sign-in instead.
      store.clear();
      if (location.hash && location.hash !== '#/') history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
    }
    if (api) void api.touchVisit().catch(() => undefined);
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
