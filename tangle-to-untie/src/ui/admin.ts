/**
 * The admin panel, admin.html (AC-42; standing requirement 14): for a HintWise admin, the people who signed in, newest
 * first, with email, name, first and last seen, the number of solves of Goeritz's loop and the fewest moves among them
 * (`admin_people()`, section 5.6). Anyone else signed in reads "This page is for HintWise admins."; signed out, the
 * page shows the sign-in buttons. Loading, empty and error states; text from other people goes in with `textContent`.
 * An answer that comes back after a change of person, or after a newer load, is dropped. A session that could not be
 * renewed (offline, the token past its hour) is a failure with "Try again", not a change of person (R4.1-2, M4-D1). Like the puzzle, the page
 * calls `record_visit()` on load while signed in and on each sign-in (AC-38, D-52).
 */
import type { User } from '@supabase/supabase-js';
import { mountSignIn, onAuth, type SignInOptions } from '../lib/auth';
import { NotAdmin, PersonChanged, renewalFailed, solvesApi, type AdminPerson, type SolvesApi } from '../lib/solves';
import { getSupabase, supabaseEnv, type AppClient } from '../lib/supabase';
import { BACK_ONLINE } from './words';

export const ADMIN_ONLY = 'This page is for HintWise admins.';
export const SIGN_IN_FIRST = 'Sign in with the buttons above to see who signed in.';
export const ADMIN_LOADING = 'Loading the people who signed in…';
export const ADMIN_EMPTY = 'Nobody has signed in to Tangle to Untie yet.';
export const ADMIN_FAILED = `Could not load the list. Check your connection and try again. ${BACK_ONLINE}`;
/** R4.2-2: "Try again" after a failed renewal, while the library tries once more (up to about half a minute). */
export const ADMIN_CHECKING = 'Checking your sign-in… This can take up to half a minute.';
export const NOT_SET_UP = 'Sign-in is not set up in this build of the app.';

export interface AdminOptions {
  client?: AppClient;
  api?: SolvesApi;
  signIn?: Omit<SignInOptions, 'client'>;
  /** Whether the build has sign-in (default: the Supabase values are set). */
  configured?: boolean;
}

export interface AdminPage {
  settled(): Promise<void>;
}

const when = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

const SKELETON = `
  <header class="top-bar">
    <h1>Admin: Tangle to Untie</h1>
    <div class="top-links"><a class="top-link" href="./">Play the puzzle</a><hw-theme-toggle></hw-theme-toggle><div class="signin-slot"></div></div>
  </header>
  <main class="admin">
    <h2>People who signed in</h2>
    <p class="admin-status" role="status" tabindex="-1"></p>
    <button type="button" class="btn" data-admin="retry" hidden>Try again</button>
    <div class="admin-people"></div>
  </main>
`;

export function mountAdmin(root: HTMLElement, opts: AdminOptions = {}): AdminPage {
  root.innerHTML = SKELETON;
  const status = root.querySelector('.admin-status') as HTMLElement;
  const retry = root.querySelector('[data-admin="retry"]') as HTMLButtonElement;
  const list = root.querySelector('.admin-people') as HTMLElement;
  const configured = opts.configured ?? supabaseEnv() !== null;
  if (!configured) {
    root.querySelector('.signin-slot')?.remove();
    status.textContent = NOT_SET_UP;
    return { settled: async () => undefined };
  }
  const client = opts.client ?? getSupabase();
  const api = opts.api ?? solvesApi(client);
  let person: User | null = null;
  let recorded: string | null = null;
  let seq = 0;
  /** The failure shown came from a session the library could not renew (M4-D1), not from a failed list (R5.1-1). */
  let renewalStuck = false;
  let pending: Promise<unknown> = Promise.resolve();

  function draw(people: AdminPerson[]): void {
    if (!people.length) {
      list.replaceChildren();
      status.textContent = ADMIN_EMPTY;
      return;
    }
    status.textContent = `${people.length} ${people.length === 1 ? 'person' : 'people'}, newest last visit first.`;
    const table = document.createElement('table');
    table.className = 'admin-table';
    const head = document.createElement('tr');
    for (const h of ['Email', 'Name', 'First seen', 'Last seen', 'Solves', 'Fewest moves']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = h;
      head.append(th);
    }
    const thead = document.createElement('thead');
    thead.append(head);
    const body = document.createElement('tbody');
    for (const p of people) {
      const tr = document.createElement('tr');
      const cells: [string, string][] = [
        ['Email', p.email],
        ['Name', p.name ?? ''],
        ['First seen', when(p.first_seen)],
        ['Last seen', when(p.last_seen)],
        ['Solves', String(p.solves)],
        ['Fewest moves', p.fewest === null ? '' : String(p.fewest)],
      ];
      for (const [label, text] of cells) {
        const td = document.createElement('td');
        td.dataset.label = label;
        td.textContent = text;
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(thead, body);
    list.replaceChildren(table);
  }

  function load(): void {
    const mine = ++seq;
    // the pressed "Try again" hides while the load runs: the focus waits on the status line, then comes back to it
    const hadFocus = document.activeElement === retry;
    retry.hidden = true;
    if (hadFocus) status.focus({ preventScroll: true });
    if (!person) {
      list.replaceChildren();
      // R4.2-2: after a failure the library tries to renew again, for up to about 30 s: say so rather than go blank;
      // an ordinary signed-out load stays blank for the instant before the answer, so "Sign in" does not flash it
      // R5.1-1: only after M4-D1's failure; a failed list followed by "Sign out" is an ordinary signed-out load
      status.textContent = renewalStuck ? ADMIN_CHECKING : '';
      renewalStuck = false;
      // M4-D1: "nobody" can also be a session the library could not renew offline; that is a failure, with Try again
      pending = renewalFailed(client).then((stuck) => {
        if (mine !== seq || person) return;
        status.textContent = stuck ? ADMIN_FAILED : SIGN_IN_FIRST;
        retry.hidden = !stuck;
        renewalStuck = stuck;
        if (stuck && document.activeElement === status) retry.focus({ preventScroll: true });
      });
      return;
    }
    renewalStuck = false;
    const id = person.id;
    if (!list.firstChild) status.textContent = ADMIN_LOADING;
    pending = api.adminPeople(id).then(
      (people) => {
        if (mine === seq) draw(people);
      },
      (e: unknown) => {
        if (mine !== seq || e instanceof PersonChanged) return;
        list.replaceChildren();
        if (e instanceof NotAdmin) status.textContent = ADMIN_ONLY;
        else {
          status.textContent = ADMIN_FAILED;
          retry.hidden = false;
          if (document.activeElement === status) retry.focus({ preventScroll: true });
        }
      },
    );
  }

  retry.addEventListener('click', () => load());
  mountSignIn(root.querySelector('.signin-slot') as HTMLElement, { ...opts.signIn, client });
  onAuth((user) => {
    const changed = (user?.id ?? null) !== (person?.id ?? null);
    person = user;
    if (!user) recorded = null;
    else if (recorded !== user.id) {
      recorded = user.id;
      void api.recordVisit(user.id).catch(() => undefined);
    }
    if (changed || !status.textContent) {
      list.replaceChildren(); // nothing of the last person's view stays
      load();
    }
  }, client);

  return {
    async settled() {
      let last: Promise<unknown> | null = null;
      while (last !== pending) {
        last = pending;
        await pending;
      }
    },
  };
}
