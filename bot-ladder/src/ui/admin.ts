/**
 * Screen 7 (SPEC section 4; US-14): the admin panel at `#/admin` (also `/admin`), AC-72 and AC-73.
 * - The people who signed in or set a display name (`admin_users()`, 0004: email, display name, first and last seen, bots, entries; newest
 *   first, up to 2,000), with "Remove name" (`admin_hide('handle')`) and, beside a removed one, "Allow a new one"
 *   (`admin_unlock`, migration 0002; AC-93, AC-94).
 * - Every ladder, class ladders too (`admin_ladders()`), with its last round's status, done, total and note, a
 *   "Run round now" button that asks the hub (AC-53) and shows the round's progress, and its entries with the
 *   moderation of an entry, a note and a bot name.
 * - "Authorize the runner": the hub's key hash, stored with `register_runner_key` (AC-57).
 * A person who is not an admin sees "Not found", and `admin_users()` refuses them in the database.
 */
import type { AdminLadder, AdminLock, AdminUser, Hub, LadderMatch, LadderStore, LockKind, RoundProgress, Standing } from '../lib/ladder.ts';
import { askInPage, el, errorLine, retryBox, when } from './dom.ts';
import { ALLOW_NEW, botLink, loadStandings, noteTail, whoOf, NOT_FOUND, NO_LADDER_HERE, REMOVE_NAME, REMOVE_NAME_ADMIN, removeNameQuestion, type PageCtx } from './ladder.ts';

export { ALLOW_NEW };
/** First and last seen of a person who set a display name without the page's sign-in (0004, CR-26). */
export const NOT_SEEN = 'Not through the page';
export const NOT_IN_STANDINGS = 'Bots in this ladder\'s matches that are no longer in its standings (withdrawn or rejected)';
/** Failed progress polls in a row before the panel stops following a round (R5.1-7 (3)). */
export const POLL_TRIES = 3;

export interface AdminCtx extends PageCtx {
  hub: Hub | null;
  confirm: (text: string) => boolean;
  /** Waits before the next progress poll (tests pass their own). */
  later?: (f: () => void, ms: number) => void;
}

const lockKey = (kind: LockKind, id: string) => `${kind}:${id}`;

/** `#/admin`. */
export function mountAdmin(root: HTMLElement, ctx: AdminCtx): void {
  const section = el('section', { class: 'pane admin', 'aria-labelledby': 'admin-heading' }, el('h2', { id: 'admin-heading' }, 'Admin'));
  const notFound = () => root.replaceChildren(el('section', { class: 'pane', id: 'not-found' }, el('h2', {}, NOT_FOUND)));
  if (!ctx.ladder) return void root.replaceChildren(el('section', { class: 'pane' }, el('p', {}, NO_LADDER_HERE)));
  if (!ctx.person) return notFound();
  const store = ctx.ladder;
  root.replaceChildren(el('section', { class: 'pane' }, el('p', { role: 'status' }, 'Loading...')));
  void store.isAdmin().then((r) => {
    if (!ctx.live()) return;
    // A failure to ask is not a "no": it is said, with Retry (R5.1-7 (4)).
    if (!r.ok) return retryBox(root, `Could not check whether you are a HintWise admin. ${r.message}`, () => mountAdmin(root, ctx));
    if (!r.value) return notFound();
    root.replaceChildren(section);
    build(section, ctx, store);
  });
}

function build(section: HTMLElement, ctx: AdminCtx, store: LadderStore): void {
  const runnerStatus = el('p', { id: 'runner-status', role: 'status' });
  const authorize = el('button', { type: 'button', id: 'authorize-runner', class: 'primary' }, 'Authorize the runner');
  authorize.addEventListener('click', () => {
    if (!ctx.hub) return void (runnerStatus.textContent = 'This build has no hub.');
    authorize.disabled = true;
    runnerStatus.textContent = "Asking the hub for its key's hash...";
    void ctx.hub.runnerKeyHash().then(async (h) => {
      if (!ctx.live()) return;
      if (!h.ok) {
        authorize.disabled = false;
        return void (runnerStatus.textContent = h.message);
      }
      const r = await store.registerRunnerKey(h.value);
      authorize.disabled = false;
      if (!ctx.live()) return;
      runnerStatus.textContent = r.ok ? `The runner is authorized (key hash ${h.value.slice(0, 12)}...). Rounds can run now; any older key is revoked.` : r.message;
    });
  });
  const people = el('div', { id: 'admin-people' });
  const ladders = el('div', { id: 'admin-ladders' });
  const locksBox = el('div', { id: 'admin-locks' });
  section.append(
    el('h3', {}, 'The runner'),
    el('p', {}, 'Rounds run on the hub with its own runner key. Authorize it once (and again after the key changes); then "Run round now" and the hub\'s scheduler can play rounds.'),
    authorize,
    runnerStatus,
    el('h3', {}, 'Ladders'),
    ladders,
    el('h3', {}, 'People who signed in or set a display name'),
    people,
    el('h3', {}, 'Removed names and notes'),
    locksBox,
  );

  let locks = new Set<string>();
  /** The opened entries of each ladder, read again after a moderation click (R5.1-7 (1)). */
  const opened = new Map<string, () => Promise<void>>();
  async function loadLocks(): Promise<void> {
    const l = await store.adminLocks();
    if (!ctx.live()) return;
    locks = new Set(l.ok ? l.value.map((x) => lockKey(x.kind, x.targetId)) : []);
    if (l.ok) locksBox.replaceChildren(lockList(l.value));
    else retryBox(locksBox, l.message, () => void afterChange());
  }
  async function loadAll(): Promise<void> {
    await loadLocks();
    if (!ctx.live()) return;
    await Promise.all([loadPeople(), loadLadders()]);
  }
  /**
   * After a moderation click: the removed fields, the people and the opened entries are read again in place. The
   * ladders' list stays, with its opened tables and a running round's progress line (R5.1-7 (1)).
   */
  async function afterChange(): Promise<void> {
    await loadLocks();
    if (!ctx.live()) return;
    await Promise.all([loadPeople(), ...[...opened.values()].map((f) => f())]);
  }

  /** The focus after a moderation click: the same field's new button in the same part, or else that part's heading. */
  function refocus(where: HTMLElement | null, key: string): void {
    if (!where || !ctx.live() || !where.isConnected) return;
    const again = where.querySelector<HTMLElement>(`button[data-mod="${key}"]`);
    if (again) return again.focus();
    const head = where.querySelector<HTMLElement>('h4') ?? where;
    head.tabIndex = -1;
    head.focus();
  }

  /**
   * The moderation buttons: "Remove ..." with admin_hide, or "Allow a new one" with admin_unlock for a locked field.
   * A bot's name (`botName` given) is asked about in the page, as on its own page, and its buttons name the bot.
   */
  function modButton(kind: LockKind | 'entry', id: string, label: string, confirmText: string, botName?: string): HTMLElement {
    const box = el('span', { class: 'mod' });
    const locked = kind !== 'entry' && locks.has(lockKey(kind, id));
    const key = lockKey(kind as LockKind, id);
    const shown = locked ? ALLOW_NEW : label;
    const b = el('button', { type: 'button', class: locked ? 'allow-new' : 'hide', 'data-kind': kind, 'data-mod': key, ...(botName === undefined ? {} : { 'aria-label': `${shown}: ${botName}` }) }, shown);
    const act = () => {
      b.disabled = true;
      // Where the click was: the focus goes back there once the part is drawn again (R5.2-3 (5)).
      const where = b.closest<HTMLElement>('.admin-ladder, #admin-people, #admin-locks');
      const done = locked ? store.adminUnlock(kind as LockKind, id) : store.adminHide(kind, id);
      void done.then((r) => {
        if (!ctx.live()) return;
        if (r.ok) void afterChange().then(() => refocus(where, key));
        else {
          b.disabled = false;
          box.append(errorLine(r.message));
        }
      });
    };
    // Only the question's yes removes: a removal that locks is never made without it (R5.3-3 (3)).
    if (!locked && kind === 'bot_name') askInPage({ trigger: b, box, question: confirmText, yes: REMOVE_NAME, yesName: `${REMOVE_NAME}: ${botName ?? ''}`, onYes: act });
    else
      b.addEventListener('click', () => {
        if (!locked && !ctx.confirm(confirmText)) return;
        act();
      });
    box.append(b);
    return box;
  }

  function lockList(list: AdminLock[]): HTMLElement {
    if (list.length === 0) return el('p', { class: 'empty' }, 'Nothing is removed.');
    const what = (l: AdminLock) => (l.kind === 'handle' ? `The display name of ${l.email ?? 'a person'}` : l.kind === 'note' ? `The agent note of "${l.botName ?? 'a bot'}" (${l.email ?? ''})` : `The bot name now "${l.botName ?? ''}" (${l.email ?? ''})`);
    return el('ul', { class: 'lock-list' }, ...list.map((l) => el('li', {}, `${what(l)}, removed ${when(l.lockedAt)}. `, modButton(l.kind, l.targetId, ALLOW_NEW, ''))));
  }

  async function loadPeople(): Promise<void> {
    if (!people.firstChild) people.replaceChildren(el('p', { role: 'status' }, 'Loading the people...'));
    const r = await store.adminUsers();
    if (!ctx.live()) return;
    if (!r.ok) return retryBox(people, r.message, () => void loadPeople());
    if (r.value.length === 0) return void people.replaceChildren(el('p', { class: 'empty' }, 'Nobody has signed in or set a display name yet.'));
    people.replaceChildren(peopleTable(r.value));
  }

  function peopleTable(list: AdminUser[]): HTMLElement {
    const body = el('tbody');
    for (const u of list) {
      const locked = locks.has(lockKey('handle', u.userId));
      const mod = u.handle !== null || locked ? modButton('handle', u.userId, 'Remove name', `Remove the display name "${u.handle ?? ''}"? Its owner cannot choose another until you allow a new one.`) : '';
      body.append(el('tr', { 'data-user': u.userId }, el('td', {}, u.email), el('td', {}, u.handle ?? (locked ? '(removed)' : '')), el('td', {}, u.firstSeen ? when(u.firstSeen) : NOT_SEEN), el('td', {}, u.lastSeen ? when(u.lastSeen) : NOT_SEEN), el('td', {}, String(u.bots)), el('td', {}, String(u.entries)), el('td', {}, mod)));
    }
    return el(
      'div',
      { class: 'table-wrap' },
      el('table', { class: 'people' }, el('thead', {}, el('tr', {}, ...['Email', 'Display name', 'First seen', 'Last seen', 'Bots', 'Entries', ''].map((h) => el('th', { scope: 'col' }, h)))), body),
    );
  }

  async function loadLadders(): Promise<void> {
    ladders.replaceChildren(el('p', { role: 'status' }, 'Loading the ladders...'));
    const r = await store.adminLadders();
    if (!ctx.live()) return;
    if (!r.ok) return retryBox(ladders, r.message, () => void loadLadders());
    ladders.replaceChildren(el('ul', { class: 'admin-ladder-list' }, ...r.value.map(ladderItem)));
  }

  const summaryOf = (l: AdminLadder) => {
    const kind = l.kind === 'public' ? `public, ${l.track === 'agent' ? 'agent' : 'human'} track` : `class ladder of ${l.teacher ?? '(no display name)'}`;
    const last = l.lastRound ? `Last round: ${l.lastStatus}, ${l.lastDone} of ${l.lastTotal} matches, started ${when(l.lastStartedAt)}${noteTail(l.lastNote, 'Note: ')}.` : 'No round yet.';
    return `${kind}; ${l.entries} ${l.entries === 1 ? 'entry' : 'entries'}. ${last}`;
  };

  function ladderItem(l: AdminLadder): HTMLElement {
    const summary = el('p', { class: 'ladder-summary' }, summaryOf(l));
    /** After a round ends: the ladder's line read again, in place, so the progress line stays. */
    const refresh = () =>
      void store.adminLadders().then((r) => {
        const now = r.ok ? r.value.find((x) => x.id === l.id) : undefined;
        if (ctx.live() && now) summary.textContent = summaryOf(now);
      });
    const progress = el('p', { class: 'round-progress', role: 'status' });
    const run = el('button', { type: 'button', class: 'run-round' }, 'Run round now');
    run.addEventListener('click', () => {
      if (!ctx.hub) return void (progress.textContent = 'This build has no hub.');
      run.disabled = true;
      progress.textContent = 'Asking the hub for a round...';
      void ctx.hub.askRound(l.id).then((r) => {
        if (!ctx.live()) return;
        const ended = () => {
          run.disabled = false;
          refresh();
        };
        if (r.ok) return follow(r.value, progress, ended);
        // A round already running (409): its progress is followed from here too (R5.1-7 (2)).
        if (r.running) return follow(r.running, progress, ended, r.message);
        run.disabled = false;
        progress.textContent = r.message;
      });
    });
    const entries = el('div', { class: 'admin-entries' });
    const gone = el('div', { class: 'admin-gone' });
    const show = el('button', { type: 'button', class: 'show-entries' }, 'Show the entries');
    const ladder = l.kind === 'public' ? ({ kind: 'public', track: l.track ?? 'human' } as const) : ({ kind: 'class', id: l.id } as const);
    const load = async (): Promise<void> => {
      // A failed read leaves no list behind, and its Retry reads both again (R5.2-3 (7)).
      const rows = await loadStandings(entries, ctx, ladder, { ladderId: l.id, agent: l.track === 'agent', extraHeading: 'Moderation', extra: (s) => entryMod(s), onRetry: () => void load() });
      if (!ctx.live()) return;
      if (rows) await loadGone(l.id, rows, gone);
      else gone.replaceChildren();
      refresh();
    };
    show.addEventListener('click', () => {
      show.hidden = true;
      opened.set(l.id, load);
      void load();
    });
    return el('li', { class: 'admin-ladder', 'data-ladder': l.id }, el('h4', {}, l.name), summary, el('div', { class: 'bot-row' }, run, show), progress, entries, gone);
  }

  /**
   * The bots of a ladder's matches that are not in its standings (withdrawn or rejected): their names stay on the
   * public match lists, so each has "Remove name (admin)" too (AC-72; R5.1-3).
   */
  async function loadGone(ladderId: string, rows: Standing[], box: HTMLElement): Promise<void> {
    const r = await store.matches(ladderId);
    if (!ctx.live()) return;
    if (!r.ok) return retryBox(box, `Could not read this ladder's matches. ${r.message}`, () => void loadGone(ladderId, rows, box));
    const inStandings = new Set(rows.map((x) => x.botId));
    const seen = new Map<string, { name: string; handle: string | null }>();
    const add = (m: LadderMatch, side: 'a' | 'b') => {
      const id = side === 'a' ? m.aBotId : m.bBotId;
      if ((side === 'a' ? m.aHouse : m.bHouse) || inStandings.has(id) || seen.has(id)) return;
      seen.set(id, { name: side === 'a' ? m.aBot : m.bBot, handle: side === 'a' ? m.aHandle : m.bHandle });
    };
    for (const m of r.value) {
      add(m, 'a');
      add(m, 'b');
    }
    if (seen.size === 0) return void box.replaceChildren();
    box.replaceChildren(
      el('p', {}, `${NOT_IN_STANDINGS}:`),
      el(
        'ul',
        { class: 'gone-list' },
        ...[...seen].map(([id, b]) =>
          el(
            'li',
            { 'data-bot': id },
            botLink(ladderId, { bot: b.name, botId: id, who: whoOf(b.handle, false) }),
            ' ',
            modButton('bot_name', id, REMOVE_NAME_ADMIN, removeNameQuestion(b.name), b.name),
          ),
        ),
      ),
    );
  }

  function entryMod(s: Standing): HTMLElement | null {
    if (s.house) return null;
    const box = el('div', { class: 'bot-row' });
    box.append(modButton('entry', s.entryId, 'Withdraw entry', `Withdraw the entry of "${s.botName}"? It stops playing; its owner can enter a new version.`));
    box.append(modButton('bot_name', s.botId, REMOVE_NAME_ADMIN, removeNameQuestion(s.botName), s.botName));
    if (s.agentNote || locks.has(lockKey('note', s.botId))) box.append(modButton('note', s.botId, 'Remove note', 'Remove this agent note? Its owner cannot write another until you allow a new one.'));
    return box;
  }

  /**
   * Polls the hub's progress of a round every 3 seconds until it ends (AC-53). A failed poll is tried again, up to
   * POLL_TRIES in a row, before the line says so and stops (R5.1-7 (3)). `first` is said before the first progress.
   */
  function follow(p: RoundProgress, line: HTMLElement, ended: () => void, first?: string): void {
    const later = ctx.later ?? ((f, ms) => void setTimeout(f, ms));
    const show = (x: RoundProgress) => {
      line.textContent = `Round ${x.status}: ${x.done} of ${x.total} matches${noteTail(x.note)}.`;
    };
    show(p);
    if (first) line.textContent = `${first} ${line.textContent}`;
    let failed = 0;
    const tick = () => {
      if (!ctx.live()) return;
      if (!['queued', 'running'].includes(p.status)) return ended();
      later(() => {
        if (!ctx.live() || !ctx.hub) return;
        void ctx.hub.progress(p.id).then((r) => {
          if (!ctx.live()) return;
          if (!r.ok) {
            failed++;
            if (failed >= POLL_TRIES) {
              line.textContent = `${r.message} The panel stopped following this round; "Run round now" shows it again while it runs.`;
              return ended();
            }
            line.textContent = `${r.message} Trying again...`;
            return tick();
          }
          failed = 0;
          p = r.value;
          show(p);
          tick();
        });
      }, 3000);
    };
    tick();
  }

  void loadAll();
}
