/**
 * The admin panel (`#/admin`, AC-71 to AC-73). Signed out, it says the page is for admins and calls nothing; signed
 * in, one `admin_stats()` call decides, and a `not_admin` answer leaves the same sentence and nothing more. An admin
 * sees the summary, the reported and hidden decks with every action (each asks first, then the lists are read again),
 * the blocked-terms box and the people who signed in. Every text from another person goes in as text (AC-74).
 */
import { CATEGORIES, CATEGORY_WORDS, type Category } from '../core/kidsafe';
import { ADMIN_ASK, cardCount, HIDDEN_WORDS, MESSAGES, REASON_WORDS, shownTitle } from '../core/messages';
import { AdminRefusal, type AdminApi, type AdminDeckView, type AdminPerson, type AdminReportRow, type AdminStats } from '../lib/sharing';
import { ask } from './dialog';
import { button, el, ignoreHeldKey, scrubInput, type Screen } from './dom';
import { localWhen } from './library';

export interface AdminDeps {
  /** The signed-in person's admin calls, or null when nobody is signed in (then nothing is called). */
  api: AdminApi | null;
  when?: (iso: string) => string;
}

/** How many times a block is repeated while the person still has a shared deck (TR-sad-2, D-33). */
export const BLOCK_TRIES = 3;

/** An action with nothing to say but "Done.". */
const nothing = (p: Promise<unknown>): Promise<null> => p.then(() => null);
const reasonWords = (r: string) => REASON_WORDS[r as keyof typeof REASON_WORDS] ?? r;

export function adminScreen(deps: AdminDeps): Screen {
  const when = deps.when ?? localWhen;
  const node = el('section', { class: 'admin' });
  let live = true;
  const api = deps.api;
  const onlyAdmins = () => node.replaceChildren(el('h1', { tabindex: '-1' }, MESSAGES.adminOnly));
  if (!api) {
    onlyAdmins();
    return { node, dispose: () => undefined };
  }

  const said = el('div', { class: 'admin-status', role: 'status' });
  const summary = el('div', { class: 'admin-summary' });
  const reports = el('div', { class: 'admin-reports' });
  const people = el('div', { class: 'admin-people' });
  const termStatus = el('div', { class: 'term-status', role: 'status' });
  /** One action at a time on the whole panel, its question included. */
  let busy = false;

  /** An action's refusal in words; `not_admin` takes the whole panel away. */
  const refused = (e: unknown) => {
    if (!live) return;
    if (e instanceof AdminRefusal && e.code === 'not_admin') return onlyAdmins();
    said.replaceChildren(el('p', { role: 'alert' }, e instanceof AdminRefusal && e.code === 'not_found' ? MESSAGES.adminNotFound : MESSAGES.adminActionFailed));
    // R5b.1-4 (b): the lists are read again after a deck or person that is gone; a failure of that read is said too.
    if (e instanceof AdminRefusal && e.code === 'not_found') void reread(said, MESSAGES.adminNotFound);
  };

  /**
   * R5b.1-4 (a): reads the lists again after an action that worked, then says `sentence` in `where`. When the lists cannot
   * be read, the action still worked: it says so, that the lists are out of date, and offers "Try again".
   */
  async function reread(where: HTMLElement, sentence: string): Promise<boolean> {
    try {
      await refresh();
    } catch (e) {
      if (!live) return false;
      if (e instanceof AdminRefusal && e.code === 'not_admin') {
        onlyAdmins();
        return false;
      }
      where.replaceChildren(
        el('p', { role: 'alert', dir: 'auto' }, `${sentence} ${MESSAGES.adminRereadFailed}`),
        el('div', { class: 'actions' }, button(MESSAGES.tryAgain, () => void reread(where, sentence))),
      );
      return false;
    }
    if (!live) return false;
    where.replaceChildren(el('p', { dir: 'auto' }, sentence));
    return true;
  }

  /** Asks, runs `act`, reads the lists again and says what happened. */
  const action = (opener: HTMLElement, question: string, confirm: string, act: () => Promise<string | null>) => () => {
    if (busy) return;
    busy = true;
    void (async () => {
      try {
        const yes = await ask({ host: node, opener, title: confirm, body: [el('p', { dir: 'auto' }, question)], confirm, safe: true });
        if (!yes || !live) return;
        let sentence: string | null;
        try {
          sentence = await act();
        } catch (e) {
          return refused(e);
        }
        if (!live) return;
        if (await reread(said, sentence ?? MESSAGES.adminDone)) node.querySelector<HTMLElement>('h1')?.focus();
      } catch (e) {
        refused(e);
      } finally {
        busy = false;
      }
    })();
  };

  function drawSummary(s: AdminStats): void {
    const row = (label: string, n: number) => [el('dt', {}, label), el('dd', {}, String(n))];
    summary.replaceChildren(
      el('h2', {}, MESSAGES.adminSummary),
      el('dl', { class: 'admin-counts' }, ...row('People', s.people), ...row('New in the last 7 days', s.new7d), ...row('Decks', s.decks), ...row('Shared decks', s.shared), ...row('Plays', s.plays), ...row('Open reports', s.openReports)),
    );
  }

  function deckDetails(d: AdminDeckView): HTMLElement {
    return el(
      'div',
      { class: 'admin-deck' },
      d.topic ? el('p', { class: 'topic', dir: 'auto' }, d.topic) : null,
      el('ol', { class: 'admin-cards', 'aria-label': `Cards of ${shownTitle(d.title)}` }, ...d.cards.map((c) => el('li', { dir: 'auto' }, c.h ? `${c.t} (clue: ${c.h})` : c.t))),
      el('h4', {}, 'Open reports'),
      d.reports.length
        ? el(
            'ul',
            { class: 'admin-report-notes' },
            ...d.reports.map((r) => el('li', {}, el('strong', {}, reasonWords(r.reason)), ` · ${when(r.createdAt)} · `, el('span', { dir: 'auto' }, r.note ?? MESSAGES.noNote))),
          )
        : el('p', { class: 'muted' }, 'None'),
    );
  }

  function reportRow(r: AdminReportRow): HTMLElement {
    const title = shownTitle(r.title);
    const details = el('div', { class: 'admin-deck-area' });
    const named = (label: string) => `${label}: ${title}`;
    const show: HTMLButtonElement = button(
      MESSAGES.showCards,
      () => {
        void api!.deck(r.deckId).then((d) => {
          if (!live) return;
          details.replaceChildren(deckDetails(d));
          show.setAttribute('aria-expanded', 'true');
        }, refused);
      },
      { 'aria-label': named(MESSAGES.showCards), 'aria-expanded': 'false' },
    );
    const actions = el('div', { class: 'actions admin-actions' }, show);
    const add = (label: string, question: string, act: () => Promise<string | null>) => {
      const b: HTMLButtonElement = button(label, () => go(), { 'aria-label': named(label) });
      const go = action(b, question, label, act);
      actions.append(b);
    };
    if (r.status === 'hidden') add(MESSAGES.restoreDeck, r.hiddenReason === 'term' ? ADMIN_ASK.restoreTerm(title) : ADMIN_ASK.restore(title), () => nothing(api!.restore(r.deckId)));
    else add(MESSAGES.hideDeck, ADMIN_ASK.hide(title), () => nothing(api!.hide(r.deckId)));
    if (r.openReports > 0) add(MESSAGES.dismissReports, ADMIN_ASK.dismiss(title), () => nothing(api!.dismiss(r.deckId)));
    add(MESSAGES.deleteDeck, ADMIN_ASK.remove(title), () => nothing(api!.remove(r.deckId)));
    if (r.ownerBlocked) add(MESSAGES.allowSharing, ADMIN_ASK.unblock(r.ownerEmail), () => nothing(api!.unblock(r.ownerId)));
    else add(MESSAGES.blockSharing, ADMIN_ASK.block(r.ownerEmail), () => blockUntilDone(r.ownerId));
    const state = r.status === 'hidden' && r.hiddenReason ? HIDDEN_WORDS[r.hiddenReason] : 'Shown on its link';
    return el(
      'li',
      { class: 'admin-report', 'data-id': r.deckId },
      el('h3', { dir: 'auto' }, title),
      el('p', {}, `${cardCount(r.cards)} · ${r.openReports === 1 ? '1 open report' : `${r.openReports} open reports`}${r.reasons.length ? ` · ${r.reasons.map(reasonWords).join(', ')}` : ''}`),
      el('p', {}, 'Owner: ', el('span', { dir: 'auto' }, r.ownerEmail), r.ownerBlocked ? el('span', { class: 'badge' }, ` · ${MESSAGES.sharingBlockedMark}`) : null),
      el('p', { class: 'muted small' }, state),
      actions,
      details,
    );
  }

  /** TR-sad-2: a share under way when the block ran escapes it, so the block is repeated while a deck is shared. */
  async function blockUntilDone(userId: string): Promise<string | null> {
    for (let i = 0; i < BLOCK_TRIES; i++) {
      await api!.block(userId);
      // R5b.1-4 (c): a person the list cannot show (past its 2,000 newest) or a list that cannot be read is not known to
      // share nothing: the block is done, and the admin is told to repeat it to be sure.
      let left: number | undefined;
      try {
        left = (await api!.users()).find((p) => p.userId === userId)?.shared;
      } catch {
        left = undefined;
      }
      if (left === undefined) return MESSAGES.adminBlockUnchecked;
      if (left === 0) return null;
      if (i === BLOCK_TRIES - 1) return MESSAGES.adminStillShared(left);
    }
    return null;
  }

  function drawReports(list: AdminReportRow[]): void {
    reports.replaceChildren(el('h2', {}, MESSAGES.adminReports), list.length ? el('ul', { class: 'admin-report-list' }, ...list.map(reportRow)) : el('p', {}, MESSAGES.adminNoReports));
  }

  function personRow(p: AdminPerson): HTMLElement {
    const cells: (string | Node)[] = [p.email, p.name, when(p.firstSeen), when(p.lastSeen), String(p.decks), String(p.shared)];
    const last = el('td', {});
    if (p.sharingBlocked) {
      const b: HTMLButtonElement = button(MESSAGES.allowSharing, () => go(), { 'aria-label': `${MESSAGES.allowSharing}: ${p.email}` });
      const go = action(b, ADMIN_ASK.unblock(p.email), MESSAGES.allowSharing, () => nothing(api!.unblock(p.userId)));
      last.append(el('span', { class: 'badge' }, MESSAGES.sharingBlockedMark), ' ', b);
      if (p.shared > 0) last.append(el('p', { class: 'notice' }, MESSAGES.adminStillShared(p.shared)));
    }
    return el('tr', { 'data-user': p.userId }, ...cells.map((c) => el('td', { dir: 'auto' }, c)), last);
  }

  function drawPeople(list: AdminPerson[]): void {
    const head = ['Email', 'Name', 'First seen', 'Last seen', 'Decks', 'Shared decks', 'Sharing'];
    people.replaceChildren(
      el('h2', {}, MESSAGES.adminPeople),
      list.length
        ? el('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': MESSAGES.adminPeople }, el('table', { class: 'admin-people-table' }, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...list.map(personRow))))
        : el('p', {}, MESSAGES.adminNoPeople),
    );
  }

  // ---- The blocked-terms box ----
  const termBox = el('input', { type: 'text', id: 'admin-term', autocomplete: 'off', spellcheck: 'false', maxlength: '80' });
  const category = el('select', { id: 'admin-category' }, ...CATEGORIES.map((c) => el('option', { value: c }, `${c} (${CATEGORY_WORDS[c]})`)));
  const termOf = () => termBox.value.trim();
  const termRefused = (e: unknown) => {
    if (!live) return;
    if (e instanceof AdminRefusal && e.code === 'bad_term') return void termStatus.replaceChildren(el('p', { role: 'alert' }, MESSAGES.adminBadTerm));
    if (e instanceof AdminRefusal && e.code === 'bad_category') return void termStatus.replaceChildren(el('p', { role: 'alert' }, MESSAGES.adminBadCategory));
    refused(e);
  };
  const termAction = (b: HTMLButtonElement, question: (t: string) => string, act: (t: string) => Promise<string>) => () => {
    const t = termOf();
    if (!t) return void termStatus.replaceChildren(el('p', { role: 'alert' }, MESSAGES.adminTermEmpty));
    if (busy) return;
    busy = true;
    void (async () => {
      try {
        const yes = await ask({ host: node, opener: b, title: b.textContent ?? '', body: [el('p', { dir: 'auto' }, question(t))], confirm: b.textContent ?? '', safe: true });
        if (!yes || !live) return;
        let sentence: string;
        try {
          sentence = await act(t);
        } catch (e) {
          return termRefused(e);
        }
        if (!live) return;
        termBox.value = '';
        await reread(termStatus, sentence);
      } catch (e) {
        termRefused(e);
      } finally {
        busy = false;
      }
    })();
  };
  const addTerm: HTMLButtonElement = button(MESSAGES.adminAddTerm, () => goAdd(), { class: 'primary' });
  // TR-sad-2: a share or an edit under way when the term is added escapes it, so the box adds it twice.
  const goAdd = termAction(addTerm, ADMIN_ASK.addTerm, async (t) => {
    const first = await api.addTerm(t, category.value as Category);
    const again = await api.addTerm(t, category.value as Category);
    return MESSAGES.adminTermAdded(first.term, first.hidden + again.hidden);
  });
  const removeTerm: HTMLButtonElement = button(MESSAGES.adminRemoveTerm, () => goRemove());
  const goRemove = termAction(removeTerm, ADMIN_ASK.removeTerm, async (t) => {
    const r = await api.removeTerm(t);
    return MESSAGES.adminTermRemoved(r.term, r.removed);
  });
  const terms = el(
    'div',
    { class: 'admin-terms' },
    el('h2', {}, MESSAGES.adminTerms),
    el('p', { class: 'muted small' }, MESSAGES.adminTermsHelp),
    el('div', { class: 'field' }, el('label', { for: termBox.id }, MESSAGES.adminTermLabel), termBox),
    el('div', { class: 'field' }, el('label', { for: category.id }, MESSAGES.adminCategoryLabel), category),
    el('div', { class: 'actions' }, addTerm, removeTerm),
    termStatus,
  );

  async function refresh(): Promise<void> {
    const [s, u, r] = await Promise.all([api!.stats(), api!.users(), api!.reports()]);
    if (!live) return;
    drawSummary(s);
    drawPeople(u);
    drawReports(r);
  }

  async function first(): Promise<void> {
    node.replaceChildren(el('h1', { tabindex: '-1' }, MESSAGES.adminHeading), el('p', { role: 'status' }, MESSAGES.adminLoading));
    let s: AdminStats;
    try {
      // AC-71: this one call decides; a non-admin's page asks nothing more.
      s = await api!.stats();
    } catch (e) {
      if (!live) return;
      if (e instanceof AdminRefusal && e.code === 'not_admin') return onlyAdmins();
      return failed();
    }
    let u: AdminPerson[];
    let r: AdminReportRow[];
    try {
      [u, r] = await Promise.all([api!.users(), api!.reports()]);
    } catch (e) {
      if (!live) return;
      if (e instanceof AdminRefusal && e.code === 'not_admin') return onlyAdmins();
      return failed();
    }
    if (!live) return;
    node.replaceChildren(el('h1', { tabindex: '-1' }, MESSAGES.adminHeading), said, summary, reports, terms, people);
    drawSummary(s);
    drawReports(r);
    drawPeople(u);
  }

  function failed(): void {
    node.replaceChildren(el('h1', { tabindex: '-1' }, MESSAGES.adminHeading), el('p', { role: 'alert' }, MESSAGES.adminFailed), el('div', { class: 'actions' }, button(MESSAGES.tryAgain, () => void first())));
  }

  node.addEventListener('keydown', ignoreHeldKey, true);
  node.addEventListener('input', scrubInput, true);
  void first();
  return { node, dispose: () => void (live = false) };
}
