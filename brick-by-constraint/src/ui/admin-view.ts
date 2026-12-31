/**
 * Admin, `#/admin` (AC-65): the people who signed in and the live shares, for a HintWise admin. "Stop sharing" on a
 * share asks first and calls `admin_block_share`, which stops every link of that person and switches their sharing
 * off; "Allow sharing again" on a blocked person calls `admin_unblock`. A person who is not an admin reads "This page
 * is for HintWise admins." and the page asks the database for nothing else. Text from other people (emails, names,
 * model names) goes in with `textContent` (AC-61). Answers are dropped after a change of person (era) and when a
 * newer load has been asked (sequence).
 */
import type { AdminPerson, AdminRepository, AdminShare } from '../lib/models';
import { el } from './dom';
import { savedTime } from './models-view';
import { STATES } from './states';

export const STOP_SHARING_ADMIN = 'Stop sharing';
export const ALLOW_AGAIN = 'Allow sharing again';

export interface AdminViewDeps {
  /** The signed-in person's admin functions, or null while nobody is signed in. */
  admin(): AdminRepository | null;
  era(): number;
}

export interface AdminView {
  readonly element: HTMLElement;
  load(): void;
  clear(): void;
  settled(): Promise<void>;
}

const when = (iso: string | null): string => (iso ? savedTime(iso) : '');

export function mountAdminView(deps: AdminViewDeps): AdminView {
  const status = el('p', { id: 'admin-status', class: 'admin-status', role: 'status' });
  const retry = el('button', { type: 'button', text: 'Try again', hidden: true });
  const people = el('div', { class: 'admin-people' });
  const shares = el('div', { class: 'admin-shares' });
  const actionStatus = el('p', { id: 'admin-action-status', role: 'status' });
  const lists = el('div', { class: 'admin-lists', hidden: true }, el('h3', { text: 'People who signed in' }), people, el('h3', { text: 'Shared models' }), shares, actionStatus);
  const element = el('section', { id: 'admin', class: 'admin-screen', 'aria-labelledby': 'admin-heading', hidden: true }, el('h2', { id: 'admin-heading', text: 'Admin', tabindex: -1 }), status, retry, lists);
  let seq = 0;
  let pending: Promise<void> = Promise.resolve();

  const fresh = (era: number, mine: number) => era === deps.era() && mine === seq;

  const drawPeople = (list: AdminPerson[]): void => {
    if (list.length === 0) {
      people.replaceChildren(el('p', { text: STATES.admin.empty }));
      return;
    }
    const head = el('tr', {}, ...['Email', 'Name', 'First seen', 'Last seen', 'Models', 'Shares', 'Sharing blocked', ''].map((h) => el('th', { scope: 'col', text: h })));
    const rows = list.map((p) => {
      const cell = el('td', {});
      if (p.sharingBlocked) {
        const allow = el('button', { type: 'button', text: ALLOW_AGAIN, 'aria-label': `${ALLOW_AGAIN} for ${p.email}` });
        allow.addEventListener('click', () => act((a) => a.unblock(p.userId), allow));
        cell.append(allow);
      }
      return el(
        'tr',
        { class: 'admin-person' },
        el('td', { text: p.email }),
        el('td', { text: p.name ?? '' }),
        el('td', { text: when(p.firstSeen) }),
        el('td', { text: when(p.lastSeen) }),
        el('td', { class: 'num', text: String(p.models) }),
        el('td', { class: 'num', text: String(p.shares) }),
        el('td', { text: p.sharingBlocked ? 'Yes' : 'No' }),
        cell,
      );
    });
    people.replaceChildren(el('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'People' }, el('table', { class: 'admin-table' }, el('thead', {}, head), el('tbody', {}, ...rows))));
  };

  const drawShares = (list: AdminShare[]): void => {
    if (list.length === 0) {
      shares.replaceChildren(el('p', { text: STATES.admin.noShares }));
      return;
    }
    const items = list.map((s) => {
      const li = el('li', { class: 'admin-share' });
      const stop = el('button', { type: 'button', text: STOP_SHARING_ADMIN, 'aria-label': `${STOP_SHARING_ADMIN}: ${s.modelName}` });
      const confirmBox = el('div', { class: 'confirm', role: 'group', 'aria-label': STOP_SHARING_ADMIN, hidden: true });
      const yes = el('button', { type: 'button', text: 'Yes, stop sharing' });
      const no = el('button', { type: 'button', text: 'Keep sharing' });
      confirmBox.append(el('p', { text: STATES.admin.confirm }), el('p', { class: 'actions' }, yes, no));
      stop.addEventListener('click', () => {
        confirmBox.hidden = false;
        no.focus();
      });
      no.addEventListener('click', () => {
        confirmBox.hidden = true;
        stop.focus();
      });
      // A share already gone changes nothing; the list is loaded again either way.
      yes.addEventListener('click', () => act((a) => a.blockShare(s.code), yes));
      li.append(el('span', { class: 'admin-share-name', text: s.modelName }), el('span', { text: ` · ${s.ownerEmail} · ${when(s.createdAt)}` }), stop, confirmBox);
      return li;
    });
    shares.replaceChildren(el('ul', { class: 'admin-share-list' }, ...items));
  };

  /**
   * An admin action: "Working...", then the lists again, or the failure sentence with the lists unchanged. The pressed
   * button waits for the answer (m5b review's note: a double press sent the call twice); it keeps the focus, so it is
   * marked `aria-disabled` rather than disabled, and a press while it waits does nothing.
   */
  function act(work: (a: AdminRepository) => Promise<unknown>, pressed: HTMLButtonElement): void {
    const a = deps.admin();
    if (!a || pressed.getAttribute('aria-disabled') === 'true') return;
    const era = deps.era();
    pressed.setAttribute('aria-disabled', 'true');
    const done = (): void => pressed.removeAttribute('aria-disabled');
    actionStatus.textContent = STATES.admin.actionLoading;
    pending = work(a).then(
      () => {
        done();
        if (era !== deps.era()) return;
        actionStatus.textContent = '';
        load();
      },
      () => {
        done();
        if (era === deps.era()) actionStatus.textContent = STATES.admin.actionError;
      },
    );
  }

  function clear(): void {
    seq += 1;
    lists.hidden = true;
    people.replaceChildren();
    shares.replaceChildren();
    actionStatus.textContent = '';
    status.textContent = '';
    retry.hidden = true;
  }

  function load(): void {
    seq += 1;
    const mine = seq;
    const a = deps.admin();
    retry.hidden = true;
    if (!a) {
      lists.hidden = true;
      status.textContent = STATES.admin.notAdmin;
      return;
    }
    const era = deps.era();
    if (lists.hidden) status.textContent = STATES.admin.loading;
    pending = a.isAdmin().then(
      async (yes) => {
        if (!fresh(era, mine)) return;
        if (!yes) {
          clear();
          status.textContent = STATES.admin.notAdmin;
          return;
        }
        try {
          const [u, s] = await Promise.all([a.users(), a.shares()]);
          if (!fresh(era, mine)) return;
          drawPeople(u);
          drawShares(s);
          status.textContent = '';
          lists.hidden = false;
        } catch {
          if (!fresh(era, mine)) return;
          status.textContent = STATES.admin.error;
          retry.hidden = false;
        }
      },
      () => {
        if (!fresh(era, mine)) return;
        status.textContent = STATES.admin.error;
        retry.hidden = false;
      },
    );
  }

  retry.addEventListener('click', () => load());
  return { element, load, clear, settled: () => pending };
}
